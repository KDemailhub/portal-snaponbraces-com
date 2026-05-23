/**
 * booking-request-submit — public (verify_jwt=false). Token-gated.
 * POST { token, pin?, requester_name, requester_phone?, requester_email?, requested_start, requested_end, notes? }
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { z } from 'https://esm.sh/zod@3.23.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2,'0')).join('');
}
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), {
  status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
});

const BodySchema = z.object({
  token: z.string().min(8).max(256),
  pin: z.union([z.string(), z.number()]).optional().nullable(),
  requester_name: z.string().min(1).max(120),
  requester_phone: z.string().max(32).optional().nullable(),
  requester_email: z.string().email().max(160).optional().nullable(),
  requested_start: z.string().datetime(),
  requested_end: z.string().datetime(),
  notes: z.string().max(1000).optional().nullable(),
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const raw = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) {
      return json({ error: 'Invalid input', detail: parsed.error.flatten().fieldErrors }, 400);
    }
    const { token, pin, requester_name, requester_phone, requester_email, requested_start, requested_end, notes } = parsed.data;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const token_hash = await sha256(token);
    const { data: link } = await admin.from('booking_links')
      .select('id, provider_user_id, pin_hash, expires_at, max_uses, used_count, revoked_at')
      .eq('token_hash', token_hash).maybeSingle();
    if (!link) return json({ error: 'Invalid link' }, 404);
    if (link.revoked_at) return json({ error: 'Link revoked' }, 410);
    if (new Date(link.expires_at).getTime() < Date.now()) return json({ error: 'Link expired' }, 410);
    if (link.used_count >= link.max_uses) return json({ error: 'Link exhausted' }, 410);
    if (link.pin_hash) {
      if (!pin || (await sha256(String(pin))) !== link.pin_hash) return json({ error: 'PIN required' }, 401);
    }

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

    const { data: row, error } = await admin.from('booking_requests').insert({
      link_id: link.id,
      requester_name: String(requester_name).slice(0, 120),
      requester_phone: requester_phone ? String(requester_phone).slice(0, 32) : null,
      requester_email: requester_email ? String(requester_email).slice(0, 160) : null,
      requested_start, requested_end,
      notes: notes ? String(notes).slice(0, 1000) : null,
      ip,
    }).select('id, status').single();

    if (error) {
      // Idempotency hit: return existing
      if (error.code === '23505') {
        const { data: existing } = await admin.from('booking_requests')
          .select('id, status').eq('link_id', link.id)
          .eq('requester_phone', requester_phone)
          .eq('requested_start', requested_start).maybeSingle();
        return json({ id: existing?.id, status: existing?.status, deduped: true });
      }
      return json({ error: error.message }, 400);
    }

    await admin.from('booking_links').update({ used_count: link.used_count + 1 }).eq('id', link.id);

    return json({ id: row.id, status: row.status });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
