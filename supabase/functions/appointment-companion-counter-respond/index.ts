/**
 * appointment-companion-counter-respond — patient (via companion link) accepts
 * or declines a staff counter-proposal on an appointment_change_request.
 *
 * POST { token, pin?, request_id, action: 'accept' | 'decline' }
 *
 * accept   → marks the change request `accepted_by_requester` (staff still
 *            need to push Approve to actually mutate the appointment) AND, as
 *            a courtesy, immediately mutates the appointment to the counter
 *            slot and closes the request as `approved` (single-tap UX, since
 *            the patient already initiated the change).
 * decline  → marks the request `rejected` with note "Declined by patient".
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

interface Body {
  token: string;
  pin?: string | null;
  request_id: string;
  action: 'accept' | 'decline';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = (await req.json()) as Body;
    if (!body?.token || !body?.request_id || !['accept', 'decline'].includes(body?.action)) {
      return json({ error: 'missing_fields' }, 400);
    }
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Validate share token + optional PIN
    const { data: pat } = await admin
      .from('patients')
      .select('id, share_token_expires_at, share_token_revoked_at, share_token_pin_hash')
      .eq('share_token', body.token)
      .maybeSingle();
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

    // Load the request and verify it belongs to this patient
    const { data: cr } = await admin
      .from('appointment_change_requests')
      .select('id, appointment_id, status, counter_start, counter_end, request_type, appointments:appointment_id(patient_id, duration_minutes)')
      .eq('id', body.request_id)
      .maybeSingle();
    // deno-lint-ignore no-explicit-any
    const apptRel = (cr as any)?.appointments;
    if (!cr || apptRel?.patient_id !== pat.id) return json({ error: 'not_found' }, 404);
    if (cr.status !== 'counter_proposed') return json({ error: 'not_counter_proposed' }, 409);

    const now = new Date().toISOString();

    if (body.action === 'decline') {
      const { error } = await admin
        .from('appointment_change_requests')
        .update({ status: 'rejected', decision_note: 'Declined by patient', updated_at: now })
        .eq('id', body.request_id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    // accept → mutate the appointment to the counter slot and close request
    if (!cr.counter_start) return json({ error: 'no_counter' }, 409);
    const start = new Date(cr.counter_start);
    const dur = apptRel?.duration_minutes || 30;
    const dateStr = start.toISOString().slice(0, 10);
    const timeStr = start.toISOString().slice(11, 19);

    const { error: aerr } = await admin
      .from('appointments')
      .update({
        appointment_date: dateStr,
        start_time: timeStr,
        duration_minutes: dur,
        status: 'confirmed',
      })
      .eq('id', cr.appointment_id);
    if (aerr) return json({ error: aerr.message }, 400);

    const { error: cerr } = await admin
      .from('appointment_change_requests')
      .update({
        status: 'approved',
        decision_note: 'Counter accepted by patient',
        updated_at: now,
      })
      .eq('id', body.request_id);
    if (cerr) return json({ error: cerr.message }, 400);

    try {
      await admin.rpc('emit_event', {
        _event_type: 'appointment.rescheduled',
        _aggregate_type: 'appointment',
        _aggregate_id: cr.appointment_id,
        _patient_id: pat.id,
        // deno-lint-ignore no-explicit-any
        _payload: { request_id: cr.id, source: 'companion_counter_accept' } as any,
      });
    } catch { /* ignore */ }

    return json({ ok: true });
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});
