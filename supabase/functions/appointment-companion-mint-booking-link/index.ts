/**
 * appointment-companion-mint-booking-link
 *
 * Token-gated. Given a patient's companion share_token (and PIN if set), mints a
 * short-lived `patient_companion`-scoped booking_link for that patient's primary
 * doctor, and returns the raw token so the patient can be redirected to /b/:token
 * to pick a slot.
 *
 * Why this exists: booking_links store only token_hash, so a portal page cannot
 * "look up" an existing link's raw URL. Each patient gets a fresh ephemeral one.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface Body {
  token: string;
  pin?: string | null;
  ttl_minutes?: number;
  max_uses?: number;
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(bytes = 24) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
}

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = (await req.json().catch(() => ({}))) as Body;
    if (!body?.token) return json({ error: 'missing_token' }, 400);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // Resolve patient via share_token.
    const { data: pat } = await admin
      .from('patients')
      .select('id, primary_user_id, share_token_expires_at, share_token_revoked_at, share_token_pin_hash, share_token_allow_self_booking')
      .eq('share_token', body.token)
      .maybeSingle();
    if (!pat) return json({ error: 'not_found' }, 404);
    if (!pat.share_token_allow_self_booking) return json({ error: 'self_booking_disabled' }, 403);
    if (pat.share_token_revoked_at) return json({ error: 'revoked' }, 403);
    if (pat.share_token_expires_at && new Date(pat.share_token_expires_at) < new Date()) {
      return json({ error: 'expired' }, 403);
    }
    if (pat.share_token_pin_hash) {
      if (!body.pin) return json({ error: 'pin_required' }, 401);
      const { data: hashed } = await admin.rpc('hash_portal_pin', { _patient_id: pat.id, _pin: body.pin });
      if (hashed !== pat.share_token_pin_hash) return json({ error: 'bad_pin' }, 401);
    }

    // Resolve provider: prefer the most recent appointment's provider_id,
    // else the patient's primary_user_id (clinic owner) as a clinic-share fallback.
    let provider_user_id: string | null = null;
    const { data: lastAppt } = await admin
      .from('appointments')
      .select('provider_id')
      .eq('patient_id', pat.id)
      .not('provider_id', 'is', null)
      .order('appointment_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastAppt?.provider_id) provider_user_id = lastAppt.provider_id;
    if (!provider_user_id) provider_user_id = pat.primary_user_id ?? null;
    if (!provider_user_id) return json({ error: 'no_provider' }, 404);

    const ttl = Math.max(15, Math.min(60 * 24 * 7, Number(body.ttl_minutes) || 60 * 24));
    const max_uses = Math.max(1, Math.min(5, Number(body.max_uses) || 2));

    const raw = randomToken(24);
    const token_hash = await sha256(raw);
    const token_prefix = raw.slice(0, 8);
    const expires_at = new Date(Date.now() + ttl * 60_000).toISOString();

    const { data: row, error } = await admin
      .from('booking_links')
      .insert({
        provider_user_id,
        scope: 'patient_companion',
        patient_id: pat.id,
        purpose: 'companion_self_request',
        token_hash,
        token_prefix,
        expires_at,
        max_uses,
        created_by: provider_user_id,
      })
      .select('id, expires_at, max_uses, scope')
      .single();
    if (error) return json({ error: 'insert_failed', detail: error.message }, 500);

    return json({ ok: true, token: raw, id: row.id, expires_at: row.expires_at, scope: row.scope });
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});
