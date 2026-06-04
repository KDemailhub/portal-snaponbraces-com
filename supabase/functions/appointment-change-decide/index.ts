/**
 * appointment-change-decide — staff endpoint to decide an appointment_change_request.
 *
 * POST { request_id, decision: 'approved'|'rejected'|'leave_as_is'|'propose_new',
 *        proposed_start?, proposed_end?, decision_note? }
 *
 * - approved (reschedule)  → mutate appointments row to proposed_start/end (or stored proposal),
 *                            mark request approved, sibling pending requests are auto-superseded
 *                            via the DB trigger.
 * - approved (cancel)      → set appointment status='cancelled'.
 * - rejected | leave_as_is → close request, no appointment change.
 * - propose_new            → request stays open, status='counter_proposed', counter_start/end set.
 *
 * Auth required. Permission: admin / coordinator / customer_agent OR appointment.provider_id.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { z } from 'https://esm.sh/zod@3.23.8';
import { checkRateLimit, rateLimitResponse } from '../_shared/rate-limit.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const BodySchema = z.object({
  request_id: z.string().uuid(),
  decision: z.enum(['approved', 'rejected', 'leave_as_is', 'propose_new']),
  proposed_start: z.string().datetime().optional(),
  proposed_end: z.string().datetime().optional(),
  decision_note: z.string().max(2000).optional(),
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const auth = req.headers.get('Authorization') || '';
    if (!auth) return json({ error: 'Unauthorized' }, 401);
    const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: 'Unauthorized' }, 401);

    const raw = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) {
      return json({ error: 'Bad request', detail: parsed.error.flatten().fieldErrors }, 400);
    }
    const { request_id, decision, proposed_start, proposed_end, decision_note } = parsed.data;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: cr } = await admin
      .from('appointment_change_requests')
      .select('id, appointment_id, request_type, proposed_start, proposed_end, status')
      .eq('id', request_id)
      .maybeSingle();
    if (!cr) return json({ error: 'Not found' }, 404);
    if (!['pending', 'counter_proposed', 'accepted_by_requester'].includes(cr.status)) {
      return json({ error: 'Already decided' }, 409);
    }

    const { data: appt } = await admin
      .from('appointments')
      .select('id, patient_id, provider_id, duration_minutes')
      .eq('id', cr.appointment_id)
      .maybeSingle();
    if (!appt) return json({ error: 'Appointment missing' }, 404);

    // Permission check
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', u.user.id);
    const roleSet = new Set((roles || []).map((r: any) => r.role));
    const isStaff = ['admin', 'coordinator', 'customer_agent'].some((r) => roleSet.has(r));
    if (!isStaff && appt.provider_id !== u.user.id) return json({ error: 'Forbidden' }, 403);

    // Rate limit: max 60 decisions per user per minute.
    const rl = await checkRateLimit(admin, u.user.id, 'appointment-change-decide', 60, 60);
    if (!rl.ok) return rateLimitResponse(rl, corsHeaders);

    const now = new Date().toISOString();

    if (decision === 'propose_new') {
      if (!proposed_start || !proposed_end) return json({ error: 'proposed_start/end required' }, 400);
      const { error } = await admin
        .from('appointment_change_requests')
        .update({
          status: 'counter_proposed',
          counter_start: proposed_start,
          counter_end: proposed_end,
          decided_by: u.user.id,
          decided_at: now,
          decision_note: decision_note || null,
          updated_at: now,
        })
        .eq('id', request_id);
      if (error) return json({ error: error.message }, 400);
      // Notify patient that staff has counter-proposed a new slot.
      try {
        await admin.rpc('emit_event', {
          _event_type: 'appointment.change_counter_proposed',
          _aggregate_type: 'appointment',
          _aggregate_id: appt.id,
          _patient_id: appt.patient_id,
          _payload: { request_id, counter_start: proposed_start, counter_end: proposed_end },
        } as any);
      } catch { /* ignore */ }
      return json({ ok: true });
    }

    if (decision === 'rejected' || decision === 'leave_as_is') {
      const { error } = await admin
        .from('appointment_change_requests')
        .update({
          status: 'rejected',
          decided_by: u.user.id,
          decided_at: now,
          decision_note: decision_note || (decision === 'leave_as_is' ? 'Left as is' : null),
          updated_at: now,
        })
        .eq('id', request_id);
      if (error) return json({ error: error.message }, 400);
      // best-effort emit
      try {
        await admin.rpc('emit_event', {
          _event_type: 'appointment.change_rejected',
          _aggregate_type: 'appointment',
          _aggregate_id: appt.id,
          _patient_id: appt.patient_id,
          _payload: { request_id, decision },
        } as any);
      } catch { /* ignore */ }
      return json({ ok: true });
    }

    // approved
    if (cr.request_type === 'cancel') {
      const { error: aerr } = await admin
        .from('appointments')
        .update({ status: 'cancelled', updated_by: u.user.id })
        .eq('id', appt.id);
      if (aerr) return json({ error: aerr.message }, 400);
    } else {
      // reschedule — prefer explicit proposed_start over stored one
      const startIso: string | null = proposed_start || cr.proposed_start;
      const endIso: string | null = proposed_end || cr.proposed_end;
      if (!startIso) return json({ error: 'No proposed_start available' }, 400);
      const start = new Date(startIso);
      const dur = appt.duration_minutes || (endIso ? Math.max(15, Math.round((new Date(endIso).getTime() - start.getTime()) / 60_000)) : 30);
      const dateStr = start.toISOString().slice(0, 10);
      const timeStr = start.toISOString().slice(11, 19);
      const { error: aerr } = await admin
        .from('appointments')
        .update({
          appointment_date: dateStr,
          start_time: timeStr,
          duration_minutes: dur,
          status: 'confirmed',
          updated_by: u.user.id,
        })
        .eq('id', appt.id);
      if (aerr) return json({ error: aerr.message }, 400);
    }

    const { error: cerr } = await admin
      .from('appointment_change_requests')
      .update({
        status: 'approved',
        decided_by: u.user.id,
        decided_at: now,
        decision_note: decision_note || null,
        updated_at: now,
      })
      .eq('id', request_id);
    if (cerr) return json({ error: cerr.message }, 400);

    try {
      await admin.rpc('emit_event', {
        _event_type: cr.request_type === 'cancel' ? 'appointment.cancelled' : 'appointment.rescheduled',
        _aggregate_type: 'appointment',
        _aggregate_id: appt.id,
        _patient_id: appt.patient_id,
        _payload: { request_id, decision, request_type: cr.request_type },
      } as any);
    } catch { /* ignore */ }

    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
