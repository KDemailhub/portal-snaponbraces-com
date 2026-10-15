/**
 * estimate-resolve — public read endpoint for the /estimate/:token share page.
 * Ported from supabase/functions/estimate-resolve/index.ts.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { guardPublicToken, registerFailedPin } from '@/lib/rate-limit.server';
import { getRequest } from '@tanstack/react-start/server';
import { verifySharePin, hashSharePin, isHashedSharePin } from '@/lib/share-pin';

export interface EstimateResolveInput {
  token: string;
  pin?: string | null;
}

const SELECT =
  'id, invoice_number, display_id, patient_name, patient_id, status, type, is_dynamic, currency_local, exchange_rate, items, share_expires_at, due_date, created_at, balance_due, merchant_details, client_details, share_pin, parent_invoice_id, place_of_supply';

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateEstimateResolve(data: unknown): EstimateResolveInput {
  const d = (data ?? {}) as Partial<EstimateResolveInput>;
  const token = typeof d.token === 'string' ? d.token : '';
  if (!TOKEN_RE.test(token)) throw new Error('not_found');
  const pin = typeof d.pin === 'string' ? d.pin.slice(0, 32) : null;
  return { token, pin };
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
  const { token, pin } = data;
  await guardPublicToken(admin, 'estimate-resolve', token, { ipLimit: 60, tokenLimit: 300 });

  // This runs on the privileged client, so row policies (including the
  // soft-delete rule) do not apply. Deleted, retired and voided documents
  // must resolve exactly like an unknown token — never disclose they existed.
  const { data: row, error } = await admin
    .from('invoices')
    .select(SELECT)
    .eq('share_token', token)
    .not('is_deleted', 'is', true)
    .maybeSingle();
  if (error || !row || row.status === 'retired') throw new Error('not_found');

  // Expiry is enforced here, not only in the UI: an expired link must not
  // serve line items, amounts, GST numbers or bank details at all.
  const expired = !!row.share_expires_at && new Date(row.share_expires_at).getTime() < Date.now();
  if (expired) return { doc: null, invoice: null, expired: true, locked: false };

  // A PIN-protected link is confidential: until the PIN verifies we return
  // only enough to render the unlock prompt.
  if (row.share_pin) {
    const ok = await verifySharePin(pin, row.share_pin);
    if (!ok) {
      if (pin && pin.trim()) await registerFailedPin(admin, 'estimate-resolve', token);
      return {
        doc: null,
        invoice: null,
        expired: false,
        locked: true,
        stub: {
          invoice_number: row.invoice_number ?? null,
          patient_name: row.patient_name ?? null,
          type: row.type ?? null,
          bad_pin: !!(pin && pin.trim()),
        },
      };
    }
    // One-time upgrade of legacy plaintext PINs to a stored hash.
    if (!isHashedSharePin(row.share_pin)) {
      try {
        await admin.from('invoices').update({ share_pin: await hashSharePin(String(pin ?? '')) }).eq('id', row.id);
      } catch { /* non-fatal */ }
    }
  }

  let child: any = null;
  if (row.status === 'approved') {
    const { data: c } = await admin
      .from('invoices')
      .select(SELECT)
      .eq('parent_invoice_id', row.id)
      .not('share_token', 'is', null)
      .not('is_deleted', 'is', true)
      .maybeSingle();
    child = c && c.status !== 'retired' ? c : null;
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

  return { doc: sanitize(row), invoice: sanitize(child), expired: false, locked: false };
}
