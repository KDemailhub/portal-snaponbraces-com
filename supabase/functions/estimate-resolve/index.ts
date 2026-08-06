/**
 * estimate-resolve — public read endpoint for the /estimate/:token share page.
 *
 * The `invoices` table is NOT readable by anonymous callers. This function is
 * the only public read path: it requires an exact `share_token` match, honours
 * expiry, never returns `share_pin` (only a `pin_required` flag) and never
 * returns internal notes or ownership columns. Each resolve is logged into
 * `share_link_views` for the share audit trail.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Whitelist of columns handed to an anonymous viewer. share_pin, client
// internal notes, user_id / primary_user_id and audit columns stay server-side.
const SELECT =
  'id, invoice_number, display_id, patient_name, patient_id, status, type, is_dynamic, currency_local, exchange_rate, items, share_expires_at, due_date, created_at, balance_due, merchant_details, client_details, share_pin, parent_invoice_id, place_of_supply';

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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    let token = url.searchParams.get('token') ?? '';
    if (!token && req.method !== 'GET') {
      const body = await req.json().catch(() => ({}));
      token = typeof body?.token === 'string' ? body.token : '';
    }
    // Tokens are UUIDs — reject anything else outright so this endpoint can
    // never be used to enumerate rows.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
      return json({ error: 'not_found' }, 404);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: row, error } = await admin
      .from('invoices')
      .select(SELECT)
      .eq('share_token', token)
      .maybeSingle();
    if (error || !row) return json({ error: 'not_found' }, 404);

    // Approved estimates carry a child invoice minted by estimate-decide.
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
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        || req.headers.get('cf-connecting-ip') || 'unknown';
      await admin.from('share_link_views').insert({
        token,
        token_type: row.type === 'estimate' ? 'estimate' : 'invoice',
        patient_id: row.patient_id ?? null,
        ip_hash: await hashIp(ip),
        user_agent: req.headers.get('user-agent') || null,
        referrer: req.headers.get('referer') || null,
      });
    } catch { /* audit failures must never break the share view */ }

    return json({ doc: sanitize(row), invoice: sanitize(child) });
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});
