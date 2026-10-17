/**
 * booking-request-submit — public. Token-gated.
 * POST { token, pin?, requester_name, requester_phone?, requester_email?, requested_start, requested_end, notes? }
 */
import { z } from 'zod';
import { requireCompanionBookingAccess } from '@/lib/companion-access.server';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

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

export function validateBookingRequestSubmit(data: unknown) {
  return BodySchema.parse(data ?? {});
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleBookingRequestSubmit(
  body: z.infer<typeof BodySchema>,
  ip: string,
) {
  const { token, pin, requester_name, requester_phone, requester_email, requested_start, requested_end, notes } = body;
  const admin = supabaseAdmin;
  const token_hash = await sha256(token);
  const { data: link } = await admin
    .from('booking_links')
    .select('id, provider_user_id, pin_hash, expires_at, max_uses, used_count, revoked_at, scope, patient_id, parent_companion_token_hash')
    .eq('token_hash', token_hash)
    .maybeSingle();
  if (!link) throw new Error('Invalid link');
  if (link.revoked_at) throw new Error('Link revoked');
  if (new Date(link.expires_at).getTime() <= Date.now()) throw new Error('Link expired');
  if (link.used_count >= link.max_uses) throw new Error('Link exhausted');
  await requireCompanionBookingAccess(link, pin);

  if (link.pin_hash) {
    if (!pin || (await sha256(String(pin))) !== link.pin_hash) throw new Error('PIN required');
  }

  const { data: row, error } = await admin
    .from('booking_requests')
    .insert({
      link_id: link.id,
      requester_name: String(requester_name).slice(0, 120),
      requester_phone: requester_phone ? String(requester_phone).slice(0, 32) : null,
      requester_email: requester_email ? String(requester_email).slice(0, 160) : null,
      requested_start,
      requested_end,
      notes: notes ? String(notes).slice(0, 1000) : null,
      ip,
    })
    .select('id, status')
    .single();

  if (error) {
    if (error.code === '23505') {
      const { data: existing } = await admin
        .from('booking_requests')
        .select('id, status')
        .eq('link_id', link.id)
        .eq('requester_phone', requester_phone ?? '')
        .eq('requested_start', requested_start)
        .maybeSingle();
      return { id: existing?.id, status: existing?.status, deduped: true };
    }
    throw new Error(error.message);
  }

  await admin.from('booking_links').update({ used_count: link.used_count + 1 }).eq('id', link.id);

  return { id: row.id, status: row.status };
}
