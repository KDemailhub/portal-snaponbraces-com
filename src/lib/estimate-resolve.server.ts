/**
 * estimate-resolve — public read endpoint for the /estimate/:token share page.
 * Ported from supabase/functions/estimate-resolve/index.ts.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { getRequest } from '@tanstack/react-start/server';

export interface EstimateResolveInput {
  token: string;
}

const SELECT =
  'id, invoice_number, display_id, patient_name, patient_id, status, type, is_dynamic, currency_local, exchange_rate, items, share_expires_at, due_date, created_at, balance_due, merchant_details, client_details, share_pin, parent_invoice_id, place_of_supply';

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateEstimateResolve(data: unknown): EstimateResolveInput {
  const d = (data ?? {}) as Partial<EstimateResolveInput>;
  const token = typeof d.token === 'string' ? d.token : '';
  if (!TOKEN_RE.test(token)) throw new Error('not_found');
  return { token };
}

function sanitize(row: any) {
  if (!row) return null;
  const { share_pin, client_details, ...rest } = row;
  const client = (client_details && typeof client_details === 'object') ? { ...client_details } : client_details;
  if (client && typeof client === 'object') delete (client as any).internal_notes;
  return { ...rest, client_details: client ?? null, pin_required: !!share_pin };
}

async function hashIp(ip: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip + '|share-link-salt'));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export async function handleEstimateResolve(data: EstimateResolveInput) {
  const admin = supabaseAdmin;
  const { token } = data;

  const { data: row, error } = await admin
    .from('invoices')
    .select(SELECT)
    .eq('share_token', token)
    .maybeSingle();
  if (error || !row) throw new Error('not_found');

  let child: any = null;
  if (row.status === 'approved') {
    const { data: c } = await admin
      .from('invoices')
      .select(SELECT)
      .eq('parent_invoice_id', row.id)
      .not('share_token', 'is', null)
      .maybeSingle();
    child = c ?? null;
  }

  try {
    const req = getRequest();
    const ip = req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || req?.headers.get('cf-connecting-ip') || 'unknown';
    await admin.from('share_link_views').insert({
      token,
      token_type: row.type === 'estimate' ? 'estimate' : 'invoice',
      patient_id: row.patient_id ?? null,
      ip_hash: await hashIp(ip),
      user_agent: req?.headers.get('user-agent') || null,
      referrer: req?.headers.get('referer') || null,
    });
  } catch { /* audit failures must never break the share view */ }

  return { doc: sanitize(row), invoice: sanitize(child) };
}
