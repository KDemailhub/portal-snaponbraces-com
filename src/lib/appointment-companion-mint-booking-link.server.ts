/**
 * appointment-companion-mint-booking-link — token-gated.
 *
 * Given a patient's companion share_token (and PIN if set), mints a short-lived
 * `patient_companion`-scoped booking_link for that patient's provider and returns
 * the raw token so the portal can redirect to /b/:token.
 */
import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const BodySchema = z.object({
  token: z.string().min(8).max(256),
  pin: z.string().max(32).optional().nullable(),
  ttl_minutes: z.number().optional().nullable(),
  max_uses: z.number().optional().nullable(),
});

export type MintCompanionBookingLinkInput = z.infer<typeof BodySchema>;

export function validateMintCompanionBookingLink(data: unknown) {
  return BodySchema.parse(data ?? {});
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

export async function handleMintCompanionBookingLink(body: MintCompanionBookingLinkInput) {
  const admin = supabaseAdmin;

  const { data: pat } = await admin
    .from('patients')
    .select('id, primary_user_id, share_token_expires_at, share_token_revoked_at, share_token_pin_hash, share_token_allow_self_booking')
    .eq('share_token', body.token)
    .maybeSingle();
  if (!pat) throw new Error('not_found');
  if (!pat.share_token_allow_self_booking) throw new Error('self_booking_disabled');
  if (pat.share_token_revoked_at) throw new Error('revoked');
  if (pat.share_token_expires_at && new Date(pat.share_token_expires_at) < new Date()) {
    throw new Error('expired');
  }
  if (pat.share_token_pin_hash) {
    if (!body.pin) throw new Error('pin_required');
    const { data: hashed } = await admin.rpc('hash_portal_pin', { _patient_id: pat.id, _pin: body.pin });
    if (hashed !== pat.share_token_pin_hash) throw new Error('bad_pin');
  }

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
  if (!provider_user_id) throw new Error('no_provider');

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
  if (error) throw new Error('insert_failed');

  return { ok: true as const, token: raw, id: row.id, expires_at: row.expires_at, scope: row.scope };
}