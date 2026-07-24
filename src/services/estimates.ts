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
    amount_usd: totals.grand_total * (input.exchange_rate ?? 1 ? 1 / (input.exchange_rate ?? 1) : 1),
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
  const { data, error } = await sb
    .from('invoices')
    .update({ status: 'sent', share_token, share_expires_at, share_pin: opts.pin ?? null })
    .eq('id', estimateId)
    .select()
    .single();
  if (error) throw error;
  await emit('estimate.sent', estimateId, data?.patient_id, { share_token });
  return data;
}

/** Server call (edge function) — called from the public estimate page. */
export async function decideEstimate(input: {
  token: string; pin?: string | null; decision: 'approve' | 'reject';
  selections?: Array<{ id: string; selected: boolean; qty?: number }>;
  note?: string;
}) {
  const { data, error } = await sb.functions.invoke('estimate-decide', { body: input });
  if (error) throw error;
  return data;
}