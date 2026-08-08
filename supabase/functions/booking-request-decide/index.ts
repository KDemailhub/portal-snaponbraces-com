/**
 * booking-request-decide — auth required.
 * POST { request_id, decision: 'approved'|'rejected', decision_note?, patient_id?, type? }
 * On approve: insert real appointments row (status pending), link back to request.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { z } from 'https://esm.sh/zod@3.23.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), {
  status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
});

const BodySchema = z.object({
  request_id: z.string().uuid(),
  decision: z.enum(['approved', 'rejected']),
  decision_note: z.string().max(2000).optional().nullable(),
  patient_id: z.string().uuid().optional().nullable(),
  type: z.string().max(64).optional().nullable(),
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
    const { request_id, decision, decision_note, patient_id, type } = parsed.data;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: br } = await admin.from('booking_requests')
      .select('id, link_id, status, requester_name, requester_phone, requester_email, requested_start, requested_end, notes')
      .eq('id', request_id).maybeSingle();
    if (!br) return json({ error: 'Not found' }, 404);
    if (br.status !== 'pending') return json({ error: 'Already decided' }, 409);

    const { data: link } = await admin.from('booking_links')
      .select('provider_user_id, scope, patient_id').eq('id', br.link_id).maybeSingle();
    if (!link) return json({ error: 'Link missing' }, 404);

    // Permission: admin/coordinator/customer_agent OR provider self
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', u.user.id);
    const roleSet = new Set((roles || []).map((r: any) => r.role));
    const isStaff = ['admin','coordinator','customer_agent'].some(r => roleSet.has(r));
    if (!isStaff && link.provider_user_id !== u.user.id) return json({ error: 'Forbidden' }, 403);

    let appointment_id: string | null = null;

    if (decision === 'approved') {
      const effectivePatient = patient_id || link.patient_id;
      if (!effectivePatient) {
        return json({ error: 'patient_id required to confirm — create or link patient first' }, 400);
      }
      const start = new Date(br.requested_start);
      const end = new Date(br.requested_end);
      const duration = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
      const dateStr = start.toISOString().slice(0,10);
      const timeStr = start.toISOString().slice(11,19);

      const { data: appt, error: aerr } = await admin.from('appointments').insert({
        patient_id: effectivePatient,
        provider_id: link.provider_user_id,
        appointment_date: dateStr,
        start_time: timeStr,
        duration_minutes: duration,
        type: type || 'consultation',
        status: 'pending_confirmation',
        notes: br.notes ? `From booking request: ${br.notes}` : 'From public booking link',
        created_by: u.user.id,
      }).select('id').single();
      if (aerr) return json({ error: aerr.message }, 400);
      appointment_id = appt.id;
    }

    const { error: uerr } = await admin.from('booking_requests').update({
      status: decision === 'approved' ? 'approved' : 'rejected',
      decided_by: u.user.id,
      decided_at: new Date().toISOString(),
      decision_note: decision_note || null,
      appointment_id,
    }).eq('id', request_id);
    if (uerr) return json({ error: uerr.message }, 400);

    // Notify the original requester. Best-effort — never block the decision.
    try {
      await admin.rpc('emit_event', {
        _event_type: decision === 'approved' ? 'booking.approved' : 'booking.rejected',
        _aggregate_type: 'booking_request',
        _aggregate_id: request_id,
        _patient_id: patient_id || link.patient_id || null,
        _payload: {
          request_id,
          appointment_id,
          decision,
          decision_note: decision_note || null,
          requester_email: br.requester_email || null,
          requester_phone: br.requester_phone || null,
          requester_name: br.requester_name || null,
        },
      } as any);
    } catch { /* ignore */ }

    return json({ ok: true, appointment_id });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
