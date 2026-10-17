/**
 * appointment-companion-request — token-gated change request from companion link.
 *
 * Patients on /p/:token submit a reschedule/cancel for one of THEIR appointments.
 * We validate the share_token (and PIN if set), confirm the appointment belongs
 * to that patient, then insert into appointment_change_requests via service role.
 */
import { z } from 'zod';
import { requireCompanionAccess } from '@/lib/companion-access.server';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const BodySchema = z.object({
  token: z.string().min(8).max(256),
  pin: z.string().max(32).optional().nullable(),
  appointment_id: z.string().uuid(),
  request_type: z.enum(['reschedule', 'cancel']),
  proposed_start: z.string().datetime().optional().nullable(),
  reason: z.string().min(1).max(1000),
});

export function validateAppointmentCompanionRequest(data: unknown) {
  return BodySchema.parse(data ?? {});
}

export async function handleAppointmentCompanionRequest(body: z.infer<typeof BodySchema>) {
  const admin = supabaseAdmin;

  const patientId = await requireCompanionAccess(body.token, body.pin);
  const pat = { id: patientId };

  const { data: appt } = await admin
    .from('appointments')
    .select('id, patient_id, duration_minutes, appointment_date, start_time')
    .eq('id', body.appointment_id)
    .maybeSingle();
  if (!appt || appt.patient_id !== pat.id) throw new Error('appointment_not_found');

  let proposed_start: string | null = null;
  let proposed_end: string | null = null;
  if (body.request_type === 'reschedule') {
    if (!body.proposed_start) throw new Error('proposed_start_required');
    const start = new Date(body.proposed_start);
    if (isNaN(start.getTime())) throw new Error('bad_proposed_start');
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
  if (insErr) throw new Error(insErr.message);

  return { ok: true };
}
