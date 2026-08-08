/**
 * booking-link-generate — auth required.
 * Mints a public booking link for a provider. Returns RAW token exactly once.
 * Stores SHA-256 hash + 8-char prefix. Optional PIN, TTL, max-uses, scope, patient binding.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2,'0')).join('');
}

function randomToken(bytes = 24) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b).map(x => x.toString(16).padStart(2,'0')).join('');
}

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), {
  status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const auth = req.headers.get('Authorization') || '';
    if (!auth) return json({ error: 'Unauthorized' }, 401);

    const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: 'Unauthorized' }, 401);

    const body = await req.json().catch(() => ({}));
    const provider_user_id: string = body.provider_user_id || u.user.id;
    const scope: string = ['clinic_share','patient_companion','lead_capture'].includes(body.scope) ? body.scope : 'clinic_share';
    const patient_id: string | null = body.patient_id || null;
    const purpose: string | null = body.purpose || null;
    const ttl_minutes: number = Math.max(15, Math.min(60*24*90, Number(body.ttl_minutes) || 1440));
    const max_uses: number = Math.max(1, Math.min(500, Number(body.max_uses) || 50));
    const pin: string | null = body.pin && String(body.pin).trim().length >= 4 ? String(body.pin).trim() : null;

    // Permission: caller must be admin/coordinator/customer_agent OR be the provider themselves
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', u.user.id);
    const roleSet = new Set((roles || []).map((r: any) => r.role));
    const isStaff = ['admin','coordinator','customer_agent'].some(r => roleSet.has(r));
    if (!isStaff && provider_user_id !== u.user.id) {
      return json({ error: 'Forbidden' }, 403);
    }

    const raw = randomToken(24);
    const token_hash = await sha256(raw);
    const token_prefix = raw.slice(0, 8);
    const pin_hash = pin ? await sha256(pin) : null;
    const expires_at = new Date(Date.now() + ttl_minutes * 60_000).toISOString();

    const { data: row, error } = await admin.from('booking_links').insert({
      provider_user_id, scope, patient_id, purpose,
      token_hash, token_prefix, pin_hash,
      expires_at, max_uses, created_by: u.user.id,
    }).select('id, expires_at, max_uses, scope, token_prefix').single();
    if (error) return json({ error: error.message }, 400);

    return json({ id: row.id, token: raw, expires_at: row.expires_at, max_uses: row.max_uses, scope: row.scope, token_prefix: row.token_prefix });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
