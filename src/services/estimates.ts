/**
 * Estimates service — Estimate → Proforma → Final lifecycle atop the shared
 * `invoices` table. Reusing invoices means every downstream module (print,
 * receipts, credit tracking, analytics, RLS) keeps working unchanged; we
 * distinguish lifecycle stages via `invoices.type` and chain them with
 * `invoices.parent_invoice_id`.
 *
 * All mutations emit `domain_events` so event-dispatcher fans out
 * notifications + emails consistently with the rest of Billing.
 */
import { supabase } from '@/integrations/supabase/client';
import { safeNum } from '@/lib/money';
import { hashSharePin } from '@/lib/share-pin';
import { getPublicUrl } from '@/lib/share-utils';
import { estimateDecide } from '@/lib/estimate-decide.functions';

const sb: any = supabase;

export type EstimateLifecycle = 'estimate' | 'proforma' | 'final';

export interface EstimateLine {
  id: string;
  product_id?: string | null;
  variant_id?: string | null;
  name: string;
  description?: string | null;
  qty: number;
  unit_price: number;
  freight_per_unit: number;
  tax_rate: number;
  /** Snapshot of the product images at estimate time so the share link
   *  keeps working even if the catalog is edited later. */
  images?: string[];
  /** Dynamic mode: line can be toggled off by the client. */
  optional?: boolean;
  /** Dynamic mode: client's current selection state. */
  selected?: boolean;
}

export function computeTotals(lines: EstimateLine[]) {
  let subtotal = 0, freight = 0, tax = 0;
  for (const l of lines) {
    if (l.optional && l.selected === false) continue;
    const qty = safeNum(l.qty);
    const line = qty * safeNum(l.unit_price);
    const lineFreight = qty * safeNum(l.freight_per_unit);
    subtotal += line;
    freight += lineFreight;
    tax += (line + lineFreight) * (safeNum(l.tax_rate) / 100);
  }
  return {
    subtotal: round(subtotal),
    freight: round(freight),
    tax: round(tax),
    grand_total: round(subtotal + freight + tax),
  };
}
const round = (n: number) => Math.round(n * 100) / 100;

async function emit(eventType: string, aggregateId: string, patientId?: string | null, payload: Record<string, unknown> = {}) {
  try {
    await sb.rpc('emit_event', {
      _event_type: eventType,
      _aggregate_type: 'invoice',
      _aggregate_id: aggregateId,
      _patient_id: patientId ?? null,
      _payload: payload,
    });
  } catch (e) { console.warn('[estimates.emit]', eventType, e); }
}

async function nextNumber(prefix: 'EST' | 'PRO' | 'INV'): Promise<string> {
  const year = new Date().getFullYear();
  // soft-delete-ok: number generator must see deleted rows so a number is never reused
  const { data } = await sb
    .from('invoices')
    .select('invoice_number')
    .like('invoice_number', `${prefix}-${year}-%`)
    .order('invoice_number', { ascending: false })
    .limit(1);
  const last = data?.[0]?.invoice_number as string | undefined;
  const n = last ? parseInt(last.split('-').pop() || '0', 10) + 1 : 1;
  return `${prefix}-${year}-${String(n).padStart(4, '0')}`;
}

export interface CreateEstimateInput {
  patient_id?: string | null;
  patient_name: string;
  primary_user_id?: string | null;
  currency_local?: string;
  exchange_rate?: number;
  fx_source?: string | null;
  is_dynamic: boolean;
  lines: EstimateLine[];
  client_details?: Record<string, unknown>;
  merchant_details?: Record<string, unknown>;
  due_date?: string | null;
}

export async function createEstimate(input: CreateEstimateInput) {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const totals = computeTotals(input.lines);
  const invoice_number = await nextNumber('EST');
  const payload = {
    user_id: user.id,
    patient_id: input.patient_id ?? null,
    patient_name: input.patient_name,
    primary_user_id: input.primary_user_id ?? null,
    type: 'estimate',
    status: 'draft',
    is_dynamic: input.is_dynamic,
    currency_local: input.currency_local ?? 'USD',
    exchange_rate: input.exchange_rate ?? 1,
    invoice_number,
    display_id: invoice_number,
    items: input.lines,
    client_details: input.client_details ?? {},
    merchant_details: input.merchant_details ?? {},
    amount_usd: Number(totals.grand_total.toFixed(2)) || 0,
    fx_source: input.fx_source ?? null,
    fx_captured_at: new Date().toISOString(),
    balance_due: totals.grand_total,
    due_date: input.due_date ?? null,
  };
  const { data, error } = await sb.from('invoices').insert(payload).select().single();
  if (error) throw error;
  await emit('estimate.created', data.id, input.patient_id ?? null, { invoice_number, is_dynamic: input.is_dynamic });
  return data;
}

export async function sendEstimate(estimateId: string, opts: { pin?: string | null; expiresInDays?: number | null } = {}) {
  const share_token = (globalThis.crypto as Crypto).randomUUID();
  const share_expires_at = opts.expiresInDays
    ? new Date(Date.now() + opts.expiresInDays * 86400_000).toISOString()
    : null;
  // PINs are stored hashed — the share page never receives the PIN, and the
  // resolve endpoint verifies it before returning the document.
  const pinTrimmed = (opts.pin ?? '').trim();
  const share_pin = pinTrimmed ? await hashSharePin(pinTrimmed) : null;
  const { data, error } = await sb
    .from('invoices')
    .update({ status: 'sent', share_token, share_expires_at, share_pin })
    .eq('id', estimateId)
    .select()
    .single();
  if (error) throw error;
  await emit('estimate.sent', estimateId, data?.patient_id, {
    share_token,
    invoice_number: data?.invoice_number ?? null,
    patient_name: data?.patient_name ?? null,
  });
  return data;
}

/** Server call (edge function) — called from the public estimate page. */
export async function decideEstimate(input: {
  token: string; pin?: string | null; decision: 'approve' | 'reject';
  selections?: Array<{ id: string; selected: boolean; qty?: number }>;
  note?: string;
}) {
  const MSG: Record<string, string> = {
    bad_pin: 'Incorrect PIN. Please check the PIN we sent you.',
    expired: 'This link has expired. Please request a fresh estimate.',
    already_decided: 'This estimate has already been decided.',
    not_found: 'This link is invalid.',
    no_items_selected: 'Select at least one item before approving.',
  };
  try {
    return await estimateDecide({ data: input });
  } catch (error: any) {
    const code = error?.message as string | undefined;
    throw new Error((code && MSG[code]) ?? (error?.message || 'Could not submit your decision.'));
  }
}

/* -------------------------------------------------------------------------
 * List / read / update / duplicate / delete
 * -----------------------------------------------------------------------*/

export interface EstimateRow {
  id: string;
  invoice_number: string | null;
  display_id: string | null;
  patient_id: string | null;
  patient_name: string;
  status: string;
  is_dynamic: boolean;
  currency_local: string | null;
  exchange_rate: number | null;
  amount_usd: number | null;
  balance_due: number | null;
  items: EstimateLine[];
  client_details: any;
  merchant_details: any;
  share_token: string | null;
  share_pin: string | null;
  share_expires_at: string | null;
  due_date: string | null;
  created_at: string;
  parent_invoice_id: string | null;
  /** Child invoice spawned on approval (resolved separately). */
  child?: { id: string; invoice_number: string | null; status: string } | null;
}

/** Terminal stages can no longer be edited or deleted — the invoice owns them. */
export const isEstimateLocked = (status: string) =>
  status === 'approved' || status === 'rejected';

export function estimateStage(row: Pick<EstimateRow, 'status' | 'share_expires_at'>) {
  if (row.status === 'approved') return 'approved';
  if (row.status === 'rejected') return 'rejected';
  if (row.share_expires_at && new Date(row.share_expires_at).getTime() < Date.now()) return 'expired';
  if (row.status === 'draft') return 'draft';
  return 'sent';
}

export async function listEstimates(): Promise<EstimateRow[]> {
  const { data, error } = await sb
    .from('invoices')
    .select('*')
    .eq('type', 'estimate')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) throw error;
  const rows = (data || []) as EstimateRow[];
  const ids = rows.map(r => r.id);
  if (ids.length) {
    const { data: kids } = await sb
      .from('invoices')
      .select('id, invoice_number, status, parent_invoice_id')
      .in('parent_invoice_id', ids)
      .eq('is_deleted', false);
    const byParent = new Map<string, any>();
    for (const k of (kids || [])) byParent.set(k.parent_invoice_id, k);
    for (const r of rows) r.child = byParent.get(r.id) ?? null;
  }
  return rows;
}

export async function getEstimate(id: string): Promise<EstimateRow> {
  const { data, error } = await sb.from('invoices').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Estimate not found');
  return data as EstimateRow;
}

export interface UpdateEstimateInput extends Omit<CreateEstimateInput, 'patient_name'> {
  patient_name: string;
}

export async function updateEstimate(id: string, input: UpdateEstimateInput) {
  const totals = computeTotals(input.lines);
  const rate = input.exchange_rate ?? 1;
  const { data, error } = await sb.from('invoices').update({
    patient_id: input.patient_id ?? null,
    patient_name: input.patient_name,
    is_dynamic: input.is_dynamic,
    currency_local: input.currency_local ?? 'USD',
    exchange_rate: rate,
    items: input.lines,
    client_details: input.client_details ?? {},
    merchant_details: input.merchant_details ?? {},
    amount_usd: Number(totals.grand_total.toFixed(2)) || 0,
    fx_source: input.fx_source ?? null,
    balance_due: totals.grand_total,
    due_date: input.due_date ?? null,
  }).eq('id', id).select().single();
  if (error) throw error;
  await emit('estimate.updated', id, input.patient_id ?? null, { total: totals.grand_total });
  return data;
}

/** Clone an estimate into a fresh draft (no share token, no parent chain). */
export async function duplicateEstimate(id: string) {
  const src = await getEstimate(id);
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const invoice_number = await nextNumber('EST');
  const totals = computeTotals(src.items || []);
  const rate = Number(src.exchange_rate) || 1;
  const client_details = { ...(src.client_details || {}) };
  delete (client_details as any).internal_notes; // notes belong to the original
  const { data, error } = await sb.from('invoices').insert({
    user_id: user.id,
    patient_id: src.patient_id,
    patient_name: src.patient_name,
    type: 'estimate',
    status: 'draft',
    is_dynamic: src.is_dynamic,
    currency_local: src.currency_local ?? 'USD',
    exchange_rate: rate,
    invoice_number,
    display_id: invoice_number,
    items: (src.items || []).map(l => ({ ...l, selected: true })),
    client_details,
    merchant_details: src.merchant_details ?? {},
    amount_usd: Number(totals.grand_total.toFixed(2)) || 0,
    fx_source: (src as any).fx_source ?? null,
    balance_due: totals.grand_total,
    due_date: null,
  }).select().single();
  if (error) throw error;
  await emit('estimate.created', data.id, src.patient_id, { invoice_number, duplicated_from: id });
  return data;
}

export async function deleteEstimate(id: string) {
  const row = await getEstimate(id);
  if (isEstimateLocked(row.status)) throw new Error('Approved or rejected estimates cannot be deleted');
  const { error } = await sb.from('invoices').update({ is_deleted: true, deleted_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
  await emit('estimate.deleted', id, row.patient_id, { invoice_number: row.invoice_number });
}

export const shareUrlFor = (token: string) => getPublicUrl(`/estimate/${token}`);