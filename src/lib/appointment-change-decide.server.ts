/**
 * appointment-change-decide — staff endpoint to decide an appointment_change_request.
 *
 * POST { request_id, decision: 'approved'|'rejected'|'leave_as_is'|'propose_new',
 *        proposed_start?, proposed_end?, decision_note? }
 *
 * Auth required. Permission: admin / coordinator / customer_agent OR appointment.provider_id.
 */
import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { checkRateLimit, RateLimitError } from '@/lib/rate-limit.server';
import { wallClockInTz, addMinutesToTime } from '@/lib/appointment-time';
import { getPracticeTz } from '@/lib/practice-tz.server';

const BodySchema = z.object({
  request_id: z.string().uuid(),
  decision: z.enum(['approved', 'rejected', 'leave_as_is', 'propose_new']),
  proposed_start: z.string().datetime().optional(),
  proposed_end: z.string().datetime().optional(),
  decision_note: z.string().max(2000).optional(),
});

export function validateAppointmentChangeDecide(data: unknown) {
  return BodySchema.parse(data ?? {});
}

export async function handleAppointmentChangeDecide(
  body: z.infer<typeof BodySchema>,
  userId: string,
) {
  const { request_id, decision, proposed_start, proposed_end, decision_note } = body;
  const admin = supabaseAdmin;

  const { data: cr } = await admin
    .from('appointment_change_requests')
    .select('id, appointment_id, request_type, proposed_start, proposed_end, status')
    .eq('id', request_id)
    .maybeSingle();
  if (!cr) throw new Error('Not found');
  if (!['pending', 'counter_proposed', 'accepted_by_requester'].includes(cr.status)) {
    throw new Error('Already decided');
  }

  const { data: appt } = await admin
    .from('appointments')
    .select('id, patient_id, provider_id, duration_minutes')
    .eq('id', cr.appointment_id)
    .maybeSingle();
  if (!appt) throw new Error('Appointment missing');

  const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', userId);
  const roleSet = new Set((roles || []).map((r: { role: string }) => r.role));
  const isStaff = ['admin', 'coordinator', 'customer_agent'].some((r) => roleSet.has(r));
  if (!isStaff && appt.provider_id !== userId) throw new Error('Forbidden');

  const rl = await checkRateLimit(admin, userId, 'appointment-change-decide', 60, 60);
  if (!rl.ok) throw new RateLimitError(rl);

  const now = new Date().toISOString();

  if (decision === 'propose_new') {
    if (!proposed_start || !proposed_end) throw new Error('proposed_start/end required');
    const { error } = await admin
      .from('appointment_change_requests')
      .update({
        status: 'counter_proposed',
        counter_start: proposed_start,
        counter_end: proposed_end,
        decided_by: userId,
        decided_at: now,
        decision_note: decision_note || null,
        updated_at: now,
      })
      .eq('id', request_id);
    if (error) throw new Error(error.message);
    try {
      await admin.rpc('emit_event', {
        _event_type: 'appointment.change_counter_proposed',
        _aggregate_type: 'appointment',
        _aggregate_id: appt.id,
        _patient_id: appt.patient_id,
        _payload: { request_id, counter_start: proposed_start, counter_end: proposed_end },
      });
    } catch {
      /* ignore */
    }
    return { ok: true };
  }

  if (decision === 'rejected' || decision === 'leave_as_is') {
    const { error } = await admin
      .from('appointment_change_requests')
      .update({
        status: 'rejected',
        decided_by: userId,
        decided_at: now,
        decision_note: decision_note || (decision === 'leave_as_is' ? 'Left as is' : null),
        updated_at: now,
      })
      .eq('id', request_id);
    if (error) throw new Error(error.message);
    try {
      await admin.rpc('emit_event', {
        _event_type: 'appointment.change_rejected',
        _aggregate_type: 'appointment',
        _aggregate_id: appt.id,
        _patient_id: appt.patient_id,
        _payload: { request_id, decision },
      });
    } catch {
      /* ignore */
    }
    return { ok: true };
  }

  // approved
  if (cr.request_type === 'cancel') {
    const { error: aerr } = await admin
      .from('appointments')
      .update({ status: 'cancelled' })
      .eq('id', appt.id);
    if (aerr) throw new Error(aerr.message);
  } else {
    const startIso: string | null = proposed_start || cr.proposed_start;
    const endIso: string | null = proposed_end || cr.proposed_end;
    if (!startIso) throw new Error('No proposed_start available');
    const start = new Date(startIso);
    const dur = appt.duration_minutes || (endIso ? Math.max(15, Math.round((new Date(endIso).getTime() - start.getTime()) / 60_000)) : 30);
    // Practice-local wall clock — appointment_date/start_time are timezone-less.
    const tz = await getPracticeTz(admin, appt.provider_id);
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
      .eq('id', appt.id);
    if (aerr) throw new Error(aerr.message);
  }

  const { error: cerr } = await admin
    .from('appointment_change_requests')
    .update({
      status: 'approved',
      decided_by: userId,
      decided_at: now,
      decision_note: decision_note || null,
      updated_at: now,
    })
    .eq('id', request_id);
  if (cerr) throw new Error(cerr.message);

  try {
    await admin.rpc('emit_event', {
      _event_type: cr.request_type === 'cancel' ? 'appointment.cancelled' : 'appointment.rescheduled',
      _aggregate_type: 'appointment',
      _aggregate_id: appt.id,
      _patient_id: appt.patient_id,
      _payload: { request_id, decision, request_type: cr.request_type },
    });
  } catch {
    /* ignore */
  }

  return { ok: true };
}
