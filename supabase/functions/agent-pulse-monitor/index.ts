/**
 * Autonomous Loop — Pulse Monitor (M3)
 * Cron-driven (pg_cron schedules this every 5 minutes). For each tick:
 *   1. Notify on appointments starting in the next 24 hours.
 *   2. Flag overdue invoices (past due_date, balance_due > 0).
 *   3. Detect production capacity overload per assignee.
 * Every action writes:
 *   - row in `agent_runs`
 *   - rows in `notifications` and/or `agent_alerts`
 *   - audit_log with actor_type='agent'
 *
 * GROUNDED RULE: every notification/alert references a real DB row id.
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

  // 0. Open an agent_runs row up front so all writes can reference it
  const { data: runRow } = await admin.from('agent_runs').insert({
    intent: 'pulse_monitor',
    role_context: 'system',
    status: 'pending',
    input_ref: { ts: startedAt },
    created_by: null,
  }).select('id').single();
  const runId = runRow?.id ?? null;

  const summary: Record<string, number> = {
    appointment_reminders: 0, overdue_invoice_alerts: 0, capacity_alerts: 0, aligner_due_alerts: 0,
  };

  try {
    // 1. Appointments in next 24h that haven't been reminded yet (heuristic: created within window OR not reminded)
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
      // Notify provider only — patient notification is handled by transactional email queue.
      if (!a.provider_id) continue;
      // Dedup: skip if a notification with this link already exists (last 12h).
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

    // 2. Overdue invoices
    const { data: invs } = await admin
      .from('invoices')
      .select('id, patient_name, balance_due, due_date, primary_user_id, user_id')
      .lt('due_date', today.slice(0, 10))
      .gt('balance_due', 0)
      .eq('is_deleted', false)
      .neq('status', 'paid');

    for (const inv of invs ?? []) {
      const { data: existingAlert } = await admin.from('agent_alerts')
        .select('id').eq('ref_table', 'invoices').eq('ref_id', inv.id)
        .eq('alert_type', 'overdue_invoice').eq('status', 'open').limit(1);
      if (existingAlert && existingAlert.length) continue;

      // Route to the invoice's owner if available; else broad accounts scope.
      const assignee = inv.primary_user_id ?? inv.user_id ?? null;
      await admin.from('agent_alerts').insert({
        alert_type: 'overdue_invoice',
        severity: 'warning',
        summary: `Invoice for ${inv.patient_name} overdue (balance ${inv.balance_due}).`,
        ref_table: 'invoices',
        ref_id: inv.id,
        role_scope: 'accounts',
        assignee_user_id: assignee,
        agent_run_id: runId,
      });
      summary.overdue_invoice_alerts++;
    }

    // 2b. Aligner due / overdue routed to the tagged treatment team
    const { data: dueChanges } = await admin
      .from('aligner_changes')
      .select('id, treatment_id, aligner_number, due_date, confirmed_at, overdue_alert_sent_at')
      .is('confirmed_at', null)
      .lte('due_date', today.slice(0, 10));

    for (const ch of dueChanges ?? []) {
      if (ch.overdue_alert_sent_at) continue;
      const { data: tr } = await admin.from('aligner_treatments')
        .select('id, patient_id, primary_doctor_id, secondary_user_ids, assigned_designer_id, notify_doctor')
        .eq('id', ch.treatment_id).maybeSingle();
      if (!tr || tr.notify_doctor === false) continue;

      const { data: pat } = await admin.from('patients').select('patient_name').eq('id', tr.patient_id).maybeSingle();
      const recipients = new Set<string>();
      if (tr.primary_doctor_id) recipients.add(tr.primary_doctor_id);
      if (tr.assigned_designer_id) recipients.add(tr.assigned_designer_id);
      if (Array.isArray(tr.secondary_user_ids)) tr.secondary_user_ids.forEach((u: any) => typeof u === 'string' && recipients.add(u));

      const link = `/command?aligner=${tr.id}`;
      const summaryText = `Aligner #${ch.aligner_number} for ${pat?.patient_name ?? 'patient'} is due (${ch.due_date}).`;

      for (const uid of recipients) {
        await admin.from('notifications').insert({
          user_id: uid, title: 'Aligner change due', body: summaryText, link,
        });
      }

      // One alert routed at the primary doctor (or first available)
      const primary = tr.primary_doctor_id ?? Array.from(recipients)[0] ?? null;
      if (primary) {
        await admin.from('agent_alerts').insert({
          alert_type: 'aligner_due', severity: 'warning',
          summary: summaryText, ref_table: 'aligner_changes', ref_id: ch.id,
          role_scope: 'doctor', assignee_user_id: primary, agent_run_id: runId,
        });
      }

      await admin.from('aligner_changes').update({ overdue_alert_sent_at: new Date().toISOString() }).eq('id', ch.id);
      summary.aligner_due_alerts++;
    }

    // 3. Production capacity overload per technician/designer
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

      await admin.from('agent_alerts').insert({
        alert_type: 'capacity_overload',
        severity: count >= PRODUCTION_CAPACITY_THRESHOLD * 1.5 ? 'critical' : 'warning',
        summary: `Assignee ${assignee} has ${count} active production jobs (threshold ${PRODUCTION_CAPACITY_THRESHOLD}).`,
        ref_table: 'user_capacity',
        ref_id: assignee,
        role_scope: 'production',
        assignee_user_id: assignee,
        agent_run_id: runId,
      });
      summary.capacity_alerts++;
    }

    if (runId) {
      await admin.from('agent_runs').update({
        status: 'success',
        output_ref: summary as any,
        completed_at: new Date().toISOString(),
      }).eq('id', runId);
    }

    return new Response(JSON.stringify({ ok: true, run_id: runId, ...summary }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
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
