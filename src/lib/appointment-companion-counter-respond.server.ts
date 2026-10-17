/**
 * appointment-companion-counter-respond — patient (via companion link) accepts
 * or declines a staff counter-proposal on an appointment_change_request.
 */
import { z } from 'zod';
import { requireCompanionAccess } from '@/lib/companion-access.server';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { wallClockInTz, addMinutesToTime } from '@/lib/appointment-time';
import { getPracticeTz } from '@/lib/practice-tz.server';

const BodySchema = z.object({
  token: z.string().min(8).max(256),
  pin: z.string().max(32).optional().nullable(),
  request_id: z.string().uuid(),
  action: z.enum(['accept', 'decline']),
});

export type CompanionCounterRespondInput = z.infer<typeof BodySchema>;

export function validateCompanionCounterRespond(data: unknown) {
  return BodySchema.parse(data ?? {});
}

export async function handleCompanionCounterRespond(body: CompanionCounterRespondInput) {
  const admin = supabaseAdmin;

  const patientId = await requireCompanionAccess(body.token, body.pin);
  const pat = { id: patientId };

  const { data: cr } = await admin
    .from('appointment_change_requests')
    .select('id, appointment_id, status, counter_start, counter_end, request_type, appointments:appointment_id(patient_id, duration_minutes, provider_id)')
    .eq('id', body.request_id)
    .maybeSingle();
  const apptRel = (cr as unknown as { appointments?: { patient_id?: string; duration_minutes?: number; provider_id?: string } } | null)?.appointments;
  if (!cr || apptRel?.patient_id !== pat.id) throw new Error('not_found');
  if (cr.status !== 'counter_proposed') throw new Error('not_counter_proposed');

  const now = new Date().toISOString();

  if (body.action === 'decline') {
    const { error } = await admin
      .from('appointment_change_requests')
      .update({ status: 'rejected', decision_note: 'Declined by patient', updated_at: now })
      .eq('id', body.request_id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  }

  if (!cr.counter_start) throw new Error('no_counter');
  const start = new Date(cr.counter_start);
  const dur = apptRel?.duration_minutes || 30;
  // Practice-local wall clock — appointment_date/start_time are timezone-less.
  const tz = await getPracticeTz(admin, apptRel?.provider_id ?? null);
  const { date: dateStr, time: timeStr } = wallClockInTz(start, tz);

  const { error: aerr } = await admin
    .from('appointments')
    .update({
      appointment_date: dateStr,
      start_time: timeStr,
      end_time: addMinutesToTime(timeStr, dur),
      duration_minutes: dur,
      status: 'confirmed',
    })
    .eq('id', cr.appointment_id);
  if (aerr) throw new Error(aerr.message);

  const { error: cerr } = await admin
    .from('appointment_change_requests')
    .update({ status: 'approved', decision_note: 'Counter accepted by patient', updated_at: now })
    .eq('id', body.request_id);
  if (cerr) throw new Error(cerr.message);

  try {
    await admin.rpc('emit_event', {
      _event_type: 'appointment.rescheduled',
      _aggregate_type: 'appointment',
      _aggregate_id: cr.appointment_id,
      _patient_id: pat.id,
      _payload: { request_id: cr.id, source: 'companion_counter_accept' },
    });
  } catch { /* best effort */ }

  return { ok: true as const };
}