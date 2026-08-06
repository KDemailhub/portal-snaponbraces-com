/**
 * booking-link-generate — auth required.
 * Mints a public booking link for a provider. Returns RAW token exactly once.
 * Stores SHA-256 hash + 8-char prefix. Optional PIN, TTL, max-uses, scope, patient binding.
 */
import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const BodySchema = z.object({
  provider_user_id: z.string().uuid().optional().nullable(),
  scope: z.string().optional().nullable(),
  patient_id: z.string().uuid().optional().nullable(),
  purpose: z.string().optional().nullable(),
  ttl_minutes: z.number().optional().nullable(),
  max_uses: z.number().optional().nullable(),
  pin: z.union([z.string(), z.number()]).optional().nullable(),
});

export function validateBookingLinkGenerate(data: unknown) {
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

export async function handleBookingLinkGenerate(
  body: z.infer<typeof BodySchema>,
  userId: string,
) {
  const provider_user_id: string = body.provider_user_id || userId;
  const scope: string = ['clinic_share', 'patient_companion', 'lead_capture'].includes(body.scope || '')
    ? (body.scope as string)
    : 'clinic_share';
  const patient_id: string | null = body.patient_id || null;
  const purpose: string | null = body.purpose || null;
  const ttl_minutes: number = Math.max(15, Math.min(60 * 24 * 90, Number(body.ttl_minutes) || 1440));
  const max_uses: number = Math.max(1, Math.min(500, Number(body.max_uses) || 50));
  const pin: string | null = body.pin && String(body.pin).trim().length >= 4 ? String(body.pin).trim() : null;

  const { data: roles } = await supabaseAdmin.from('user_roles').select('role').eq('user_id', userId);
  const roleSet = new Set((roles || []).map((r: { role: string }) => r.role));
  const isStaff = ['admin', 'coordinator', 'customer_agent'].some((r) => roleSet.has(r));
  if (!isStaff && provider_user_id !== userId) {
    throw new Error('Forbidden');
  }

  const raw = randomToken(24);
  const token_hash = await sha256(raw);
  const token_prefix = raw.slice(0, 8);
  const pin_hash = pin ? await sha256(pin) : null;
  const expires_at = new Date(Date.now() + ttl_minutes * 60_000).toISOString();

  const { data: row, error } = await supabaseAdmin
    .from('booking_links')
    .insert({
      provider_user_id,
      scope,
      patient_id,
      purpose,
      token_hash,
      token_prefix,
      pin_hash,
      expires_at,
      max_uses,
      created_by: userId,
    })
    .select('id, expires_at, max_uses, scope, token_prefix')
    .single();
  if (error) throw new Error(error.message);

  return {
    id: row.id,
    token: raw,
    expires_at: row.expires_at,
    max_uses: row.max_uses,
    scope: row.scope,
    token_prefix: row.token_prefix,
  };
}
