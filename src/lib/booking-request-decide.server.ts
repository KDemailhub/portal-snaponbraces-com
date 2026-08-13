/**
 * booking-request-decide — auth required.
 * POST { request_id, decision: 'approved'|'rejected', decision_note?, patient_id?, type? }
 * On approve: insert real appointments row (status pending_confirmation), link back to request.
 */
import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { wallClockInTz, addMinutesToTime } from '@/lib/appointment-time';
import { getPracticeTz } from '@/lib/practice-tz.server';

const BodySchema = z.object({
  request_id: z.string().uuid(),
  decision: z.enum(['approved', 'rejected']),
  decision_note: z.string().max(2000).optional().nullable(),
  patient_id: z.string().uuid().optional().nullable(),
  type: z.string().max(64).optional().nullable(),
});

export function validateBookingRequestDecide(data: unknown) {
  return BodySchema.parse(data ?? {});
}

export async function handleBookingRequestDecide(
  body: z.infer<typeof BodySchema>,
  userId: string,
) {
  const { request_id, decision, decision_note, patient_id, type } = body;
  const admin = supabaseAdmin;

  const { data: br } = await admin
    .from('booking_requests')
    .select('id, link_id, status, requester_name, requester_phone, requester_email, requested_start, requested_end, notes')
    .eq('id', request_id)
    .maybeSingle();
  if (!br) throw new Error('Not found');
  if (br.status !== 'pending') throw new Error('Already decided');

  const { data: link } = await admin
    .from('booking_links')
    .select('provider_user_id, scope, patient_id')
    .eq('id', br.link_id)
    .maybeSingle();
  if (!link) throw new Error('Link missing');

  const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', userId);
  const roleSet = new Set((roles || []).map((r: { role: string }) => r.role));
  const isStaff = ['admin', 'coordinator', 'customer_agent'].some((r) => roleSet.has(r));
  if (!isStaff && link.provider_user_id !== userId) throw new Error('Forbidden');

  let appointment_id: string | null = null;

  if (decision === 'approved') {
    const effectivePatient = patient_id || link.patient_id;
    if (!effectivePatient) {
      throw new Error('patient_id required to confirm — create or link patient first');
    }
    const start = new Date(br.requested_start);
    const end = new Date(br.requested_end);
    const duration = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
    // Practice-local wall clock — appointment_date/start_time are timezone-less.
    const tz = await getPracticeTz(admin, link.provider_user_id);
    const { date: dateStr, time: timeStr } = wallClockInTz(start, tz);

    const { data: appt, error: aerr } = await admin
      .from('appointments')
      .insert({
        patient_id: effectivePatient,
        provider_id: link.provider_user_id,
        appointment_date: dateStr,
        start_time: timeStr,
        end_time: addMinutesToTime(timeStr, duration),
        duration_minutes: duration,
        type: type || 'consultation',
        status: 'pending_confirmation',
        notes: br.notes ? `From booking request: ${br.notes}` : 'From public booking link',
        created_by: userId,
      })
      .select('id')
      .single();
    if (aerr) throw new Error(aerr.message);
    appointment_id = appt.id;
  }

  const { error: uerr } = await admin
    .from('booking_requests')
    .update({
      status: decision === 'approved' ? 'approved' : 'rejected',
      decided_by: userId,
      decided_at: new Date().toISOString(),
      decision_note: decision_note || null,
      appointment_id,
    })
    .eq('id', request_id);
  if (uerr) throw new Error(uerr.message);

  try {
    await admin.rpc('emit_event', {
      _event_type: decision === 'approved' ? 'booking.approved' : 'booking.rejected',
      _aggregate_type: 'booking_request',
      _aggregate_id: request_id,
      _patient_id: patient_id ?? link.patient_id ?? undefined,
      _payload: {
        request_id,
        appointment_id,
        decision,
        decision_note: decision_note || null,
        requester_email: br.requester_email || null,
        requester_phone: br.requester_phone || null,
        requester_name: br.requester_name || null,
      },
    });
  } catch {
    /* best-effort */
  }

  return { ok: true, appointment_id };
}
