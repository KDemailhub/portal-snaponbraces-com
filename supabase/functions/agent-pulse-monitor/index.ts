/**
 * Autonomous Loop — Pulse Monitor (M3, Phase 4 update)
 * Cron-driven (pg_cron schedules this every 5 minutes). For each tick:
 *   1. Notify provider about appointments starting in the next 24 hours.
 *   2. Emit `invoice.overdue` events for invoices past due_date with balance > 0.
 *   3. Emit `aligner.change_overdue` events for unconfirmed past-due aligner changes.
 *   4. Emit `production.capacity_overload` events for assignees over threshold.
 *
 * Phase 4 change: instead of writing notifications/agent_alerts directly, we now
 * emit domain_events and let the event-dispatcher reactions fan out. The pulse
 * monitor is purely a *detector* — the bus is the system.
 *
 * Idempotency:
 *   - appointments: dedup on notifications.link in last 12h.
 *   - invoices: dedup via existing open agent_alerts (which downstream reactions create).
 *   - aligner: dedup via aligner_changes.overdue_alert_sent_at flag.
 *   - capacity: dedup via existing open agent_alerts on user_capacity ref.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PRODUCTION_CAPACITY_THRESHOLD = 8; // jobs per assignee

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const startedAt = new Date().toISOString();

  const { data: runRow } = await admin.from('agent_runs').insert({
    intent: 'pulse_monitor',
    role_context: 'system',
    status: 'pending',
    input_ref: { ts: startedAt },
    created_by: null,
  }).select('id').single();
  const runId = runRow?.id ?? null;

  const summary: Record<string, number> = {
    appointment_reminders: 0,
    invoice_overdue_events: 0,
    aligner_overdue_events: 0,
    capacity_events: 0,
    vendor_ack_overdue: 0,
    vendor_eta_overdue: 0,
  };

  const emit = async (event_type: string, aggregate_type: string, aggregate_id: string,
                     patient_id: string | null, payload: Record<string, any>) => {
    await admin.rpc('emit_event' as any, {
      _event_type: event_type,
      _aggregate_type: aggregate_type,
      _aggregate_id: aggregate_id,
      _patient_id: patient_id,
      _payload: payload,
    });
  };

  try {
    // 1. Appointment reminders (still direct notifications — UX-only, no business chain).
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const today = new Date().toISOString();
    const { data: appts } = await admin
      .from('appointments')
      .select('id, patient_id, provider_id, appointment_date, start_time, type')
      .gte('appointment_date', today.slice(0, 10))
      .lte('appointment_date', tomorrow.slice(0, 10))
      .eq('is_deleted', false)
      .in('status', ['scheduled', 'confirmed']);

    for (const a of appts ?? []) {
      if (!a.provider_id) continue;
      const link = `/appointments?focus=${a.id}`;
      const { data: existing } = await admin.from('notifications')
        .select('id').eq('user_id', a.provider_id).eq('link', link).limit(1);
      if (existing && existing.length) continue;

      await admin.from('notifications').insert({
        user_id: a.provider_id,
        title: 'Upcoming appointment within 24h',
        body: `Appointment ${a.type ?? ''} at ${a.start_time}`,
        link,
      });
      summary.appointment_reminders++;
    }

    // 2. Overdue invoices → emit invoice.overdue (dedup via open agent_alerts)
    const { data: invs } = await admin
      .from('invoices')
      .select('id, patient_name, patient_id, balance_due, due_date, primary_user_id, user_id')
      .lt('due_date', today.slice(0, 10))
      .gt('balance_due', 0)
      .eq('is_deleted', false)
      .neq('status', 'paid');

    for (const inv of invs ?? []) {
      const { data: existingAlert } = await admin.from('agent_alerts')
        .select('id').eq('ref_table', 'invoices').eq('ref_id', inv.id)
        .eq('alert_type', 'overdue_invoice').eq('status', 'open').limit(1);
      if (existingAlert && existingAlert.length) continue;

      await emit('invoice.overdue', 'invoice', inv.id, inv.patient_id, {
        patient_name: inv.patient_name,
        balance_due: inv.balance_due,
        due_date: inv.due_date,
        primary_user_id: inv.primary_user_id ?? inv.user_id ?? null,
      });

      // Persist a tracking alert so dedup remains stable across pulses.
      await admin.from('agent_alerts').insert({
        alert_type: 'overdue_invoice', severity: 'warning',
        summary: `Invoice for ${inv.patient_name} overdue (balance ${inv.balance_due}).`,
        ref_table: 'invoices', ref_id: inv.id,
        role_scope: 'accounts', assignee_user_id: inv.primary_user_id ?? inv.user_id ?? null,
        agent_run_id: runId,
      });
      summary.invoice_overdue_events++;
    }

    // 3. Aligner overdue → emit aligner.change_overdue
    const { data: dueChanges } = await admin
      .from('aligner_changes')
      .select('id, treatment_id, aligner_number, due_date, confirmed_at, overdue_alert_sent_at')
      .is('confirmed_at', null)
      .lte('due_date', today.slice(0, 10));

    for (const ch of dueChanges ?? []) {
      if (ch.overdue_alert_sent_at) continue;
      const { data: tr } = await admin.from('aligner_treatments')
        .select('id, patient_id, primary_doctor_id, notify_doctor')
        .eq('id', ch.treatment_id).maybeSingle();
      if (!tr || tr.notify_doctor === false) continue;

      const { data: pat } = await admin.from('patients').select('patient_name').eq('id', tr.patient_id).maybeSingle();

      await emit('aligner.change_overdue', 'aligner_change', ch.id, tr.patient_id, {
        treatment_id: tr.id,
        aligner_number: ch.aligner_number,
        due_date: ch.due_date,
        patient_name: pat?.patient_name ?? null,
        primary_doctor_id: tr.primary_doctor_id,
      });

      await admin.from('aligner_changes').update({ overdue_alert_sent_at: new Date().toISOString() }).eq('id', ch.id);
      summary.aligner_overdue_events++;
    }

    // 4. Production capacity overload → emit production.capacity_overload
    const { data: jobs } = await admin
      .from('production_jobs')
      .select('assigned_designer, assigned_technician, status, is_deleted')
      .eq('is_deleted', false)
      .neq('status', 'completed');

    const tally = new Map<string, number>();
    for (const j of jobs ?? []) {
      for (const k of [j.assigned_designer, j.assigned_technician]) {
        if (!k) continue;
        tally.set(k, (tally.get(k) ?? 0) + 1);
      }
    }
    for (const [assignee, count] of tally) {
      if (count < PRODUCTION_CAPACITY_THRESHOLD) continue;
      const { data: existingAlert } = await admin.from('agent_alerts')
        .select('id').eq('ref_table', 'user_capacity').eq('ref_id', assignee)
        .eq('alert_type', 'capacity_overload').eq('status', 'open').limit(1);
      if (existingAlert && existingAlert.length) continue;

      await emit('production.capacity_overload', 'user_capacity', assignee, null, {
        assignee_user_id: assignee,
        active_jobs: count,
        threshold: PRODUCTION_CAPACITY_THRESHOLD,
        severity: count >= PRODUCTION_CAPACITY_THRESHOLD * 1.5 ? 'critical' : 'warning',
      });

      await admin.from('agent_alerts').insert({
        alert_type: 'capacity_overload',
        severity: count >= PRODUCTION_CAPACITY_THRESHOLD * 1.5 ? 'critical' : 'warning',
        summary: `Assignee ${assignee} has ${count} active production jobs (threshold ${PRODUCTION_CAPACITY_THRESHOLD}).`,
        ref_table: 'user_capacity', ref_id: assignee,
        role_scope: 'production', assignee_user_id: assignee,
        agent_run_id: runId,
      });
      summary.capacity_events++;
    }

    // 5. Vendor order ack overdue (>48h since email_sent, no ack)
    const ackCutoff = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const { data: pendingAck } = await admin
      .from('vendor_orders')
      .select('id, patient_id, vendor_name, created_at, lot_kind, lot_id')
      .eq('status', 'email_sent')
      .lte('updated_at', ackCutoff);
    for (const v of pendingAck ?? []) {
      const { data: dup } = await admin.from('domain_events')
        .select('id').eq('event_type', 'vendor_order.ack_overdue')
        .eq('aggregate_id', v.id)
        .gte('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString())
        .limit(1);
      if (dup && dup.length) continue;
      await emit('vendor_order.ack_overdue', 'vendor_order', v.id, v.patient_id, {
        vendor_name: v.vendor_name, lot_kind: v.lot_kind, lot_id: v.lot_id,
      });
      summary.vendor_ack_overdue++;
    }

    // 6. Vendor order ETA overdue
    const todayDate = new Date().toISOString().slice(0, 10);
    const { data: lateEta } = await admin
      .from('vendor_orders')
      .select('id, patient_id, vendor_name, expected_arrival_date, lot_kind, lot_id')
      .lt('expected_arrival_date', todayDate)
      .in('status', ['acknowledged', 'in_production', 'shipped_by_vendor']);
    for (const v of lateEta ?? []) {
      const { data: dup } = await admin.from('domain_events')
        .select('id').eq('event_type', 'vendor_order.eta_overdue')
        .eq('aggregate_id', v.id)
        .gte('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString())
        .limit(1);
      if (dup && dup.length) continue;
      await emit('vendor_order.eta_overdue', 'vendor_order', v.id, v.patient_id, {
        vendor_name: v.vendor_name, eta: v.expected_arrival_date,
        lot_kind: v.lot_kind, lot_id: v.lot_id,
      });
      summary.vendor_eta_overdue++;
    }

    if (runId) {
      await admin.from('agent_runs').update({
        status: 'success', output_ref: summary as any,
        completed_at: new Date().toISOString(),
      }).eq('id', runId);
    }

    return new Response(JSON.stringify({ ok: true, run_id: runId, ...summary }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e: any) {
    if (runId) {
      await admin.from('agent_runs').update({
        status: 'failed', error: String(e?.message ?? e), completed_at: new Date().toISOString(),
      }).eq('id', runId);
    }
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
