/**
 * appointment-companion-request — token-gated change request from companion link.
 *
 * Patients on /p/:token submit a reschedule/cancel for one of THEIR appointments.
 * We validate the share_token (and PIN if set), confirm the appointment belongs
 * to that patient, then insert into appointment_change_requests via service role.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'https://esm.sh/zod@3.23.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const BodySchema = z.object({
  token: z.string().min(8).max(256),
  pin: z.string().max(32).optional().nullable(),
  appointment_id: z.string().uuid(),
  request_type: z.enum(['reschedule', 'cancel']),
  proposed_start: z.string().datetime().optional().nullable(),
  reason: z.string().min(1).max(1000),
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const raw = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) {
      return json({ error: 'invalid_input', detail: parsed.error.flatten().fieldErrors }, 400);
    }
    const body = parsed.data;

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Resolve patient via share_token (with PIN check if applicable).
    const { data: pat, error: pErr } = await admin
      .from('patients')
      .select('id, patient_name, share_token_expires_at, share_token_revoked_at, share_token_pin_hash')
      .eq('share_token', body.token)
      .maybeSingle();
    if (pErr) return json({ error: 'lookup_failed' }, 500);
    if (!pat) return json({ error: 'not_found' }, 404);
    if (pat.share_token_revoked_at) return json({ error: 'revoked' }, 403);
    if (pat.share_token_expires_at && new Date(pat.share_token_expires_at) < new Date()) {
      return json({ error: 'expired' }, 403);
    }
    if (pat.share_token_pin_hash) {
      if (!body.pin) return json({ error: 'pin_required' }, 401);
      const { data: hashed } = await admin.rpc('hash_portal_pin', { _patient_id: pat.id, _pin: body.pin });
      if (hashed !== pat.share_token_pin_hash) return json({ error: 'bad_pin' }, 401);
    }

    // Verify the appointment belongs to this patient.
    const { data: appt } = await admin
      .from('appointments')
      .select('id, patient_id, duration_minutes, appointment_date, start_time')
      .eq('id', body.appointment_id)
      .maybeSingle();
    if (!appt || appt.patient_id !== pat.id) return json({ error: 'appointment_not_found' }, 404);

    let proposed_start: string | null = null;
    let proposed_end: string | null = null;
    if (body.request_type === 'reschedule') {
      if (!body.proposed_start) return json({ error: 'proposed_start_required' }, 400);
      const start = new Date(body.proposed_start);
      if (isNaN(start.getTime())) return json({ error: 'bad_proposed_start' }, 400);
      const dur = appt.duration_minutes || 30;
      proposed_start = start.toISOString();
      proposed_end = new Date(start.getTime() + dur * 60_000).toISOString();
    }

    const { error: insErr } = await admin.from('appointment_change_requests').insert({
      appointment_id: body.appointment_id,
      request_type: body.request_type,
      proposed_start,
      proposed_end,
      reason: body.reason.trim().slice(0, 1000),
      requester_kind: 'patient_companion',
      requested_by: null,
    });
    if (insErr) return json({ error: 'insert_failed', detail: insErr.message }, 500);

    return json({ ok: true }, 200);
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});

function json(payload: unknown, status: number) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
