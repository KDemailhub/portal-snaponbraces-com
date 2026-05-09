/**
 * E2E lifecycle simulation harness (server-side, service-role).
 *
 * Walks 12 lifecycle scenarios through the database and asserts that
 * domain_events + event_reaction_runs fire as designed.
 *
 * Returns a JSON report. Caller (script) writes it to /mnt/documents/e2e-report.md.
 *
 * Auth: requires the caller to send the SERVICE_ROLE_KEY in `x-admin-key`.
 * The function itself runs with SUPABASE_SERVICE_ROLE_KEY to bypass RLS.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-key",
};

interface Step { label: string; status: "pass" | "fail" | "skip"; detail: string; }
interface Scenario { name: string; steps: Step[]; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // Auth gate: caller must present the service-role key via x-admin-key.
  // Used by both the manual admin runner and the nightly pg_cron job.
  const provided = req.headers.get("x-admin-key");
  if (!provided || provided !== serviceKey) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const reqUrl = new URL(req.url);
  const onlyParam = reqUrl.searchParams.get("scenario");
  const onlySet = onlyParam ? new Set(onlyParam.split(",").map((s) => s.trim())) : null;
  const runIf = (n: number) => !onlySet || onlySet.has(String(n));

  const PREFIX = `E2E_${Date.now()}`;
  const scenarios: Scenario[] = [];
  const cleanup: Array<() => Promise<void>> = [];

  // ---------- Helpers ----------
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const pokeDispatcher = async () => {
    try {
      await fetch(`${url}/functions/v1/event-dispatcher`, {
        method: "POST",
        headers: { Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
        body: "{}",
      }).then((r) => r.text());
    } catch { /* ignore */ }
  };

  async function assertEvent(scenario: Scenario, label: string, eventType: string, aggregateId: string) {
    // Wait up to 6s for the event to land (triggers are sync but allow buffer).
    for (let i = 0; i < 6; i++) {
      const { count } = await admin
        .from("domain_events")
        .select("id", { count: "exact", head: true })
        .eq("event_type", eventType)
        .eq("aggregate_id", aggregateId);
      if ((count ?? 0) >= 1) {
        scenario.steps.push({ label, status: "pass", detail: `event \`${eventType}\` emitted (${count})` });
        return;
      }
      await sleep(1000);
    }
    scenario.steps.push({ label, status: "fail", detail: `**MISSING** event \`${eventType}\` for ${aggregateId}` });
  }

  async function assertNoDuplicate(scenario: Scenario, label: string, eventType: string, aggregateId: string) {
    const { count } = await admin
      .from("domain_events")
      .select("id", { count: "exact", head: true })
      .eq("event_type", eventType)
      .eq("aggregate_id", aggregateId);
    if ((count ?? 0) <= 1) {
      scenario.steps.push({ label, status: "pass", detail: `no duplicate (${count})` });
    } else {
      scenario.steps.push({ label, status: "fail", detail: `**DUPLICATE** \`${eventType}\` fired ${count} times` });
    }
  }

  async function assertReactions(scenario: Scenario, label: string, eventType: string, aggregateId: string) {
    const { data: reactionsList } = await admin
      .from("event_reactions")
      .select("name")
      .eq("event_type", eventType)
      .eq("is_active", true);
    const expected = (reactionsList || []).map((r: any) => r.name);
    if (expected.length === 0) {
      scenario.steps.push({ label, status: "skip", detail: `no reactions registered for \`${eventType}\`` });
      return;
    }
    // Poke the dispatcher so we don't wait for cron.
    await pokeDispatcher();
    // Up to 80s for the dispatcher (cron is 1m).
    for (let i = 0; i < 80; i++) {
      const { data: events } = await admin
        .from("domain_events")
        .select("id")
        .eq("event_type", eventType)
        .eq("aggregate_id", aggregateId);
      const eventIds = (events || []).map((e: any) => e.id);
      if (eventIds.length > 0) {
        const { data: runs } = await admin
          .from("event_reaction_runs")
          .select("reaction_name, status")
          .in("event_id", eventIds);
        const succeeded = new Set(
          (runs || []).filter((r: any) => r.status === "succeeded" || r.status === "success").map((r: any) => r.reaction_name),
        );
        const missing = expected.filter((n) => !succeeded.has(n));
        if (missing.length === 0) {
          scenario.steps.push({ label, status: "pass", detail: `${expected.length}/${expected.length} reactions ran` });
          return;
        }
        if (i === 79) {
          scenario.steps.push({ label, status: "fail", detail: `pending: ${missing.join(", ")}` });
          return;
        }
      }
      await sleep(1000);
    }
    scenario.steps.push({ label, status: "fail", detail: `no events found to evaluate reactions` });
  }

  async function setupPatientAndProvider(): Promise<{ patientId: string; providerId: string } | null> {
    const { data: roleRow } = await admin
      .from("user_roles")
      .select("user_id")
      .in("role", ["doctor", "admin"])
      .limit(1)
      .maybeSingle();
    if (!roleRow) return null;
    const { data: pat, error: pe } = await admin
      .from("patients")
      .insert({ patient_name: `${PREFIX}_Patient`, patient_age: 30, patient_sex: "F", contact_email: `${PREFIX}@e2e.local` })
      .select("id")
      .single();
    if (pe || !pat) return null;
    cleanup.push(async () => { await admin.from("patients").delete().eq("id", pat.id); });
    return { patientId: pat.id, providerId: roleRow.user_id };
  }

  // ---------- Run ----------
  const ctx = await setupPatientAndProvider();
  if (!ctx) {
    return new Response(JSON.stringify({ error: "Could not set up test patient/provider" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const { patientId, providerId } = ctx;

  // -------- Scenario 1: appt confirm → check-in → completed --------
  if (runIf(1)) {
    const s: Scenario = { name: "1 — Appointment: confirm → check-in → completed", steps: [] };
    scenarios.push(s);
    const { data: a } = await admin.from("appointments").insert({
      patient_id: patientId, provider_id: providerId,
      appointment_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      start_time: "10:00:00", duration_minutes: 30, type: "consultation",
      status: "pending_confirmation", created_by: providerId,
    }).select("id").single();
    if (!a) { s.steps.push({ label: "create", status: "fail", detail: "insert failed" }); }
    else {
      cleanup.push(async () => { await admin.from("appointments").delete().eq("id", a.id); });
      await admin.from("appointments").update({ status: "confirmed" }).eq("id", a.id);
      await assertEvent(s, "Confirmed event", "appointment.confirmed", a.id);
      await assertNoDuplicate(s, "No duplicate confirm", "appointment.confirmed", a.id);
      await assertReactions(s, "Confirm reactions", "appointment.confirmed", a.id);

      await admin.from("appointments").update({ status: "checked_in", checked_in_at: new Date().toISOString(), checked_in_by: providerId }).eq("id", a.id);
      await assertEvent(s, "Checked-in event", "appointment.checked_in", a.id);
      await assertReactions(s, "Check-in reactions", "appointment.checked_in", a.id);

      await admin.from("appointments").update({ status: "completed" }).eq("id", a.id);
      await assertEvent(s, "Completed event", "appointment.completed", a.id);
      await assertReactions(s, "Completed reactions", "appointment.completed", a.id);
    }
  }

  // -------- Scenario 2: reschedule → cancel --------
  if (runIf(2)) {
    const s: Scenario = { name: "2 — Reschedule then cancel", steps: [] };
    scenarios.push(s);
    const { data: a } = await admin.from("appointments").insert({
      patient_id: patientId, provider_id: providerId,
      appointment_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      start_time: "11:00:00", duration_minutes: 30, type: "consultation",
      status: "confirmed", created_by: providerId,
    }).select("id").single();
    if (a) {
      cleanup.push(async () => { await admin.from("appointments").delete().eq("id", a.id); });
      await admin.from("appointments").update({
        appointment_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        start_time: "14:00:00",
      }).eq("id", a.id);
      await assertEvent(s, "Rescheduled event", "appointment.rescheduled", a.id);
      await assertReactions(s, "Reschedule reactions", "appointment.rescheduled", a.id);

      await admin.from("appointments").update({ status: "cancelled" }).eq("id", a.id);
      await assertEvent(s, "Cancelled event", "appointment.cancelled", a.id);
      await assertNoDuplicate(s, "No duplicate cancel", "appointment.cancelled", a.id);
      await assertReactions(s, "Cancel reactions", "appointment.cancelled", a.id);
    }
  }

  // -------- Scenario 3: no-show --------
  if (runIf(3)) {
    const s: Scenario = { name: "3 — No-show", steps: [] };
    scenarios.push(s);
    const { data: a } = await admin.from("appointments").insert({
      patient_id: patientId, provider_id: providerId,
      appointment_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      start_time: "09:00:00", duration_minutes: 30, type: "consultation",
      status: "confirmed", created_by: providerId,
    }).select("id").single();
    if (a) {
      cleanup.push(async () => { await admin.from("appointments").delete().eq("id", a.id); });
      await admin.from("appointments").update({ status: "no_show" }).eq("id", a.id);
      await assertEvent(s, "No-show event", "appointment.no_show", a.id);
      await assertReactions(s, "No-show reactions", "appointment.no_show", a.id);
    }
  }

  // -------- Scenario 4: walk-in clinical finding --------
  if (runIf(4)) {
    const s: Scenario = { name: "4 — Walk-in: clinical finding", steps: [] };
    scenarios.push(s);
    const { data: f } = await admin.from("clinical_findings").insert({
      patient_id: patientId, provider_id: providerId,
      finding_description: "E2E walk-in finding", severity: "moderate", created_by: providerId,
    }).select("id").single();
    if (f) {
      cleanup.push(async () => { await admin.from("clinical_findings").delete().eq("id", f.id); });
      await assertEvent(s, "Finding created", "clinical_finding.created", f.id);
      await assertReactions(s, "Finding reactions", "clinical_finding.created", f.id);
    }
  }

  // -------- Scenario 5: plan approve → completed --------
  if (runIf(5)) {
    const s: Scenario = { name: "5 — Treatment plan: approve → completed", steps: [] };
    scenarios.push(s);
    // Create a phase for the plan to live under
    const { data: ph, error: phe } = await admin.from("phases").insert({
      patient_id: patientId, phase_name: `${PREFIX}_Phase`, status: "active",
    }).select("id").single();
    if (phe || !ph) {
      s.steps.push({ label: "create phase", status: "skip", detail: phe?.message || "" });
    } else {
      cleanup.push(async () => { await admin.from("phases").delete().eq("id", ph.id); });
      const { data: p, error: pe } = await admin.from("treatment_plans").insert({
        phase_id: ph.id, plan_name: `${PREFIX} Plan`, status: "draft",
      }).select("id").single();
      if (pe || !p) {
        s.steps.push({ label: "create plan", status: "skip", detail: pe?.message || "" });
      } else {
        cleanup.push(async () => { await admin.from("treatment_plans").delete().eq("id", p.id); });
        await admin.from("treatment_plans").update({ status: "approved" }).eq("id", p.id);
        await assertEvent(s, "Plan approved event", "treatment_plan.approved", p.id);
        await assertReactions(s, "Plan-approved reactions", "treatment_plan.approved", p.id);

        await admin.from("treatment_plans").update({ status: "completed" }).eq("id", p.id);
        await assertEvent(s, "Plan completed event", "treatment_plan.completed", p.id);
        await assertReactions(s, "Plan-completed reactions", "treatment_plan.completed", p.id);
      }
    }
  }

  // -------- Scenario 6: case request submit → convert --------
  if (runIf(6)) {
    const s: Scenario = { name: "6 — Case request: submit → convert", steps: [] };
    scenarios.push(s);
    const { data: cr } = await admin.from("case_requests").insert({
      patient_name: `${PREFIX}_CR`, request_type: "aligner",
      status: "pending_review", user_id: providerId, is_submitted: true,
    }).select("id").single();
    if (cr) {
      cleanup.push(async () => { await admin.from("case_requests").delete().eq("id", cr.id); });
      await assertEvent(s, "Submitted event", "case_request.submitted", cr.id);
      await assertReactions(s, "Submit reactions", "case_request.submitted", cr.id);
      await admin.from("case_requests").update({ status: "converted", converted_at: new Date().toISOString() }).eq("id", cr.id);
      await assertEvent(s, "Converted event", "case_request.converted", cr.id);
      await assertReactions(s, "Convert reactions", "case_request.converted", cr.id);
    }
  }

  // -------- Scenario 7: standalone production job --------
  if (runIf(7)) {
    const s: Scenario = { name: "7 — Standalone production job → delivered", steps: [] };
    scenarios.push(s);
    const { data: j, error: je } = await admin.from("production_jobs").insert({
      patient_id: patientId, job_type: "aligner", arch: "upper",
      current_stage: "queued", status: "active", created_by: providerId,
    } as any).select("id").single();
    if (je || !j) {
      s.steps.push({ label: "create", status: "fail", detail: je?.message || "insert failed" });
    } else {
      cleanup.push(async () => { await admin.from("production_jobs").delete().eq("id", j.id); });
      for (const stage of ["in_progress", "qc", "ready_dispatch", "dispatched", "delivered"]) {
        await admin.from("production_jobs").update({ current_stage: stage }).eq("id", j.id);
        await sleep(500);
      }
      await assertEvent(s, "Stage changed", "job.stage_changed", j.id);
      await assertReactions(s, "Stage reactions", "job.stage_changed", j.id);
    }
  }

  // -------- Scenario 8: aligner overdue (manual emit) --------
  if (runIf(8)) {
    const s: Scenario = { name: "8 — Aligner change overdue", steps: [] };
    scenarios.push(s);
    const { data: tr, error: te } = await admin.from("aligner_treatments").insert({
      patient_id: patientId, arch: "upper",
      start_date: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
      total_aligners: 10, primary_doctor_id: providerId, created_by: providerId,
    }).select("id").single();
    if (te || !tr) {
      s.steps.push({ label: "create treatment", status: "skip", detail: te?.message || "" });
    } else {
      cleanup.push(async () => {
        await admin.from("aligner_changes").delete().eq("treatment_id", tr.id);
        await admin.from("aligner_treatments").delete().eq("id", tr.id);
      });
      await admin.from("aligner_changes").insert({
        treatment_id: tr.id, aligner_number: 1,
        due_date: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10),
      });
      await admin.from("domain_events").insert({
        event_type: "aligner.change_overdue", aggregate_type: "aligner_treatment",
        aggregate_id: tr.id, patient_id: patientId,
        payload: { treatment_id: tr.id, aligner_number: 1, primary_doctor_id: providerId, patient_id: patientId },
      });
      await assertEvent(s, "Overdue event", "aligner.change_overdue", tr.id);
      await assertReactions(s, "Overdue reactions", "aligner.change_overdue", tr.id);
    }
  }

  // -------- Scenario 9: inventory low stock --------
  if (runIf(9)) {
    const s: Scenario = { name: "9 — Inventory low stock", steps: [] };
    scenarios.push(s);
    const { data: it } = await admin.from("inventory_items").insert({
      name: `${PREFIX}_Item`, current_stock: 10, min_stock: 3, unit: "pcs",
    }).select("id").single();
    if (it) {
      cleanup.push(async () => {
        await admin.from("inventory_transactions").delete().eq("item_id", it.id);
        await admin.from("inventory_items").delete().eq("id", it.id);
      });
      await admin.from("inventory_transactions").insert({
        item_id: it.id, qty: -8, transaction_type: "usage", created_by: providerId,
      });
      await admin.from("inventory_items").update({ current_stock: 2 }).eq("id", it.id);
      await assertEvent(s, "Low stock event", "inventory.low_stock", it.id);
      await assertReactions(s, "Inventory reactions", "inventory.low_stock", it.id);
    }
  }

  // -------- Scenario 10: invoice paid --------
  if (runIf(10)) {
    const s: Scenario = { name: "10 — Invoice paid", steps: [] };
    scenarios.push(s);
    const { data: inv } = await admin.from("invoices").insert({
      patient_id: patientId, patient_name: `${PREFIX}_Patient`,
      amount_usd: 1000, status: "sent", user_id: providerId,
    }).select("id").single();
    if (inv) {
      cleanup.push(async () => { await admin.from("invoices").delete().eq("id", inv.id); });
      await admin.from("invoices").update({ status: "paid", balance_due: 0 }).eq("id", inv.id);
      await assertEvent(s, "Invoice paid event", "invoice.paid", inv.id);
      await assertReactions(s, "Invoice reactions", "invoice.paid", inv.id);
    }
  }

  // -------- Scenario 11: consent signed --------
  if (runIf(11)) {
    const s: Scenario = { name: "11 — Consent signed", steps: [] };
    scenarios.push(s);
    let { data: tpl } = await admin.from("consent_templates")
      .select("id").eq("is_active", true).limit(1).maybeSingle();
    if (!tpl) {
      // Seed a minimal active template for this run.
      const { data: newTpl } = await admin.from("consent_templates").insert({
        name: `${PREFIX}_Template`, body_html: "<p>E2E consent</p>", is_active: true,
      }).select("id").single();
      tpl = newTpl;
      if (tpl) cleanup.push(async () => { await admin.from("consent_templates").delete().eq("id", tpl!.id); });
    }
    if (!tpl) {
      s.steps.push({ label: "find/seed template", status: "fail", detail: "could not seed consent_templates" });
    } else {
      const { data: c } = await admin.from("patient_consents").insert({
        patient_id: patientId, template_id: tpl.id, status: "draft",
      }).select("id").single();
      if (c) {
        cleanup.push(async () => { await admin.from("patient_consents").delete().eq("id", c.id); });
        await admin.from("patient_consents").update({ status: "signed", signed_at: new Date().toISOString() }).eq("id", c.id);
        await assertEvent(s, "Consent signed event", "consent.signed", c.id);
        await assertReactions(s, "Consent reactions", "consent.signed", c.id);
      }
    }
  }

  // -------- Scenario 12: shipment lifecycle --------
  // Shipments live at the project level (patient_id == project_id) via job_ids.
  // We seed a patient + production_job so the emitter can resolve the project
  // and the delivery notification reaches doctor + patient.
  if (runIf(12)) {
    const s: Scenario = { name: "12 — Shipment created → delivered", steps: [] };
    scenarios.push(s);
    const { data: pat } = await admin.from("patients").insert({
      patient_name: `${PREFIX}_ShipPatient`, primary_user_id: providerId,
    } as any).select("id").single();
    if (pat) cleanup.push(async () => { await admin.from("patients").delete().eq("id", (pat as any).id); });
    const { data: job } = await admin.from("production_jobs").insert({
      patient_id: (pat as any)?.id, job_type: "aligner", arch: "upper",
      status: "ready_dispatch", current_stage: "ready_dispatch", created_by: providerId,
    } as any).select("id").single();
    if (job) cleanup.push(async () => { await admin.from("production_jobs").delete().eq("id", (job as any).id); });

    const { data: sh, error: she } = await admin.from("shipments").insert({
      job_ids: job ? [(job as any).id] : [], status: "in_transit", courier_name: "E2E_Courier",
      tracking_number: `${PREFIX}_TRK`, created_by: providerId,
    } as any).select("id").single();
    if (she || !sh) {
      s.steps.push({ label: "create shipment", status: "fail", detail: she?.message || "insert failed" });
    } else {
      cleanup.push(async () => { await admin.from("shipments").delete().eq("id", (sh as any).id); });
      await assertEvent(s, "Shipment created", "shipment.created", (sh as any).id);
      await admin.from("shipments").update({ status: "delivered", delivery_date: new Date().toISOString().slice(0, 10) }).eq("id", (sh as any).id);
      await assertEvent(s, "Shipment delivered", "shipment.delivered", (sh as any).id);
      await assertReactions(s, "Delivered reactions", "shipment.delivered", (sh as any).id);
    }
  }

  // -------- Scenario 13: RLS denial path (anon cannot read patients) --------
  if (runIf(13)) {
    const s: Scenario = { name: "13 — RLS denial: anon read blocked", steps: [] };
    scenarios.push(s);
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (!anonKey) {
      s.steps.push({ label: "anon client", status: "skip", detail: "SUPABASE_ANON_KEY not set" });
    } else {
      const anon = createClient(url, anonKey, { auth: { persistSession: false } });
      const { data, error } = await anon.from("patients").select("id").eq("id", patientId).maybeSingle();
      if (data) {
        s.steps.push({ label: "anon SELECT patients", status: "fail", detail: "RLS allowed anon read — leak!" });
      } else {
        s.steps.push({ label: "anon SELECT patients", status: "pass", detail: `denied (${error?.code ?? "no row"})` });
      }
      const { error: ie } = await anon.from("patients").insert({ patient_name: `${PREFIX}_anon` } as any);
      if (!ie) s.steps.push({ label: "anon INSERT patients", status: "fail", detail: "RLS allowed anon write — leak!" });
      else s.steps.push({ label: "anon INSERT patients", status: "pass", detail: `denied (${ie.code ?? "rls"})` });
    }
  }

  // -------- Scenario 14: soft-delete cascade --------
  // Soft-deleting a patient should hide downstream phases/plans from non-admin reads.
  // We assert the is_deleted flag is preserved and queryable.
  if (runIf(14)) {
    const s: Scenario = { name: "14 — Soft-delete cascade integrity", steps: [] };
    scenarios.push(s);
    const { data: pat } = await admin.from("patients").insert({
      patient_name: `${PREFIX}_SoftDel`, primary_user_id: providerId,
    } as any).select("id").single();
    if (pat) cleanup.push(async () => { await admin.from("patients").delete().eq("id", (pat as any).id); });
    const { data: ph } = await admin.from("phases").insert({
      patient_id: (pat as any)?.id, phase_name: "E2E Phase", phase_order: 1,
    } as any).select("id").single();
    if (ph) cleanup.push(async () => { await admin.from("phases").delete().eq("id", (ph as any).id); });
    if (ph) {
      await admin.from("phases").update({ is_deleted: true } as any).eq("id", (ph as any).id);
      const { data: hidden } = await admin.from("phases")
        .select("id,is_deleted").eq("id", (ph as any).id).maybeSingle();
      if ((hidden as any)?.is_deleted === true) {
        s.steps.push({ label: "soft-delete phase", status: "pass", detail: "is_deleted=true persisted" });
      } else {
        s.steps.push({ label: "soft-delete phase", status: "fail", detail: "flag did not persist" });
      }
      // Restore should clear the flag
      await admin.from("phases").update({ is_deleted: false } as any).eq("id", (ph as any).id);
      const { data: restored } = await admin.from("phases")
        .select("is_deleted").eq("id", (ph as any).id).maybeSingle();
      if ((restored as any)?.is_deleted === false) {
        s.steps.push({ label: "restore phase", status: "pass", detail: "is_deleted cleared" });
      } else {
        s.steps.push({ label: "restore phase", status: "fail", detail: "restore failed" });
      }
    } else {
      s.steps.push({ label: "create phase", status: "fail", detail: "insert failed" });
    }
  }

  // -------- Scenario 15: concurrent edits to the same row --------
  // Two near-simultaneous updates should both land (last-writer-wins) without errors.
  if (runIf(15)) {
    const s: Scenario = { name: "15 — Concurrent edits last-writer-wins", steps: [] };
    scenarios.push(s);
    const { data: pat } = await admin.from("patients").insert({
      patient_name: `${PREFIX}_Concurrent`, primary_user_id: providerId,
    } as any).select("id").single();
    if (pat) {
      cleanup.push(async () => { await admin.from("patients").delete().eq("id", (pat as any).id); });
      const [r1, r2] = await Promise.all([
        admin.from("patients").update({ patient_name: `${PREFIX}_A` }).eq("id", (pat as any).id),
        admin.from("patients").update({ patient_name: `${PREFIX}_B` }).eq("id", (pat as any).id),
      ]);
      if (r1.error || r2.error) {
        s.steps.push({ label: "parallel updates", status: "fail", detail: r1.error?.message || r2.error?.message || "" });
      } else {
        const { data: final } = await admin.from("patients").select("patient_name").eq("id", (pat as any).id).maybeSingle();
        const name = (final as any)?.patient_name ?? "";
        if (name === `${PREFIX}_A` || name === `${PREFIX}_B`) {
          s.steps.push({ label: "parallel updates", status: "pass", detail: `winner=${name.replace(PREFIX, "")}` });
        } else {
          s.steps.push({ label: "parallel updates", status: "fail", detail: `unexpected=${name}` });
        }
      }
    }
  }

  // -------- Scenario 16: orphan integrity (FK enforcement) --------
  // Inserting a child row with a non-existent parent_id should be rejected.
  if (runIf(16)) {
    const s: Scenario = { name: "16 — Orphan integrity / FK enforcement", steps: [] };
    scenarios.push(s);
    const fakeId = "00000000-0000-0000-0000-000000000000";
    const { error } = await admin.from("phases").insert({
      patient_id: fakeId, phase_name: "Orphan", phase_order: 99,
    } as any);
    if (!error) {
      s.steps.push({ label: "FK enforcement on phases.patient_id", status: "fail", detail: "orphan insert allowed!" });
    } else {
      s.steps.push({ label: "FK enforcement on phases.patient_id", status: "pass", detail: `rejected (${error.code})` });
    }
    const { error: ae } = await admin.from("aligner_changes").insert({
      treatment_id: fakeId, aligner_number: 1, due_date: new Date().toISOString().slice(0, 10),
    } as any);
    if (!ae) {
      s.steps.push({ label: "FK enforcement on aligner_changes.treatment_id", status: "fail", detail: "orphan insert allowed!" });
    } else {
      s.steps.push({ label: "FK enforcement on aligner_changes.treatment_id", status: "pass", detail: `rejected (${ae.code})` });
    }
  }

  // -------- Scenario 17: billing × production × inventory loop --------
  // Job completion should auto-create a draft invoice with line items
  // pulled from case_request_items and decrement linked inventory.
  if (runIf(17)) {
    const s: Scenario = { name: "17 — Billing/Production/Inventory loop on job completion", steps: [] };
    scenarios.push(s);

    // Seed an inventory item with known stock.
    const { data: inv } = await admin.from("inventory_items").insert({
      name: `${PREFIX}_Resin`, category: "material", unit: "ml",
      current_stock: 100, min_stock: 10, cost_per_unit: 1,
    } as any).select("id, current_stock").single();
    if (!inv) {
      s.steps.push({ label: "seed inventory", status: "fail", detail: "insert failed" });
    } else {
      cleanup.push(async () => { await admin.from("inventory_items").delete().eq("id", (inv as any).id); });

      // Case request + line items linked to inventory.
      const { data: cr } = await admin.from("case_requests").insert({
        patient_name: `${PREFIX}_Loop`, request_type: "aligner",
        status: "in_review", user_id: providerId, is_submitted: true,
      }).select("id").single();
      if (!cr) {
        s.steps.push({ label: "seed case_request", status: "fail", detail: "insert failed" });
      } else {
        cleanup.push(async () => { await admin.from("case_requests").delete().eq("id", (cr as any).id); });

        await admin.from("case_request_items").insert([{
          case_request_id: (cr as any).id, item_name: "Aligner stage", qty: 2, rate: 250,
          inventory_item_id: (inv as any).id, sort_order: 0,
        }] as any);

        // Production job tied to the case request and patient.
        const { data: j } = await admin.from("production_jobs").insert({
          patient_id: patientId, case_request_id: (cr as any).id,
          job_type: "aligner", arch: "upper", current_stage: "queued",
          status: "active", created_by: providerId,
        } as any).select("id").single();
        if (!j) {
          s.steps.push({ label: "seed production_job", status: "fail", detail: "insert failed" });
        } else {
          cleanup.push(async () => { await admin.from("production_jobs").delete().eq("id", (j as any).id); });

          // Drive the job to completed.
          await admin.from("production_jobs")
            .update({ current_stage: "completed", status: "completed" })
            .eq("id", (j as any).id);
          await sleep(800);

          // Assert: invoice was auto-created with non-zero amount.
          const { data: inv2 } = await admin.from("invoices")
            .select("id, status, amount_usd, items")
            .eq("production_job_id", (j as any).id)
            .maybeSingle();
          if (!inv2) {
            s.steps.push({ label: "auto-invoice created", status: "fail", detail: "no invoice row" });
          } else {
            cleanup.push(async () => { await admin.from("invoices").delete().eq("id", (inv2 as any).id); });
            const amount = Number((inv2 as any).amount_usd || 0);
            const items = Array.isArray((inv2 as any).items) ? (inv2 as any).items : [];
            if ((inv2 as any).status === "draft" && amount === 500 && items.length === 1) {
              s.steps.push({ label: "auto-invoice created", status: "pass", detail: `draft, amount=${amount}, lines=${items.length}` });
            } else {
              s.steps.push({ label: "auto-invoice created", status: "fail", detail: `status=${(inv2 as any).status}, amount=${amount}, lines=${items.length}` });
            }
          }

          // Assert: inventory transaction posted + stock decremented.
          const { data: tx } = await admin.from("inventory_transactions")
            .select("id, qty, transaction_type")
            .eq("job_id", (j as any).id);
          if (!tx || tx.length === 0) {
            s.steps.push({ label: "inventory consumption", status: "fail", detail: "no transactions" });
          } else {
            const totalUsed = tx.reduce((sum: number, t: any) => sum + Number(t.qty || 0), 0);
            const { data: invAfter } = await admin.from("inventory_items")
              .select("current_stock").eq("id", (inv as any).id).maybeSingle();
            const remaining = Number((invAfter as any)?.current_stock || 0);
            if (totalUsed === 2 && remaining === 98) {
              s.steps.push({ label: "inventory consumption", status: "pass", detail: `used=${totalUsed}, remaining=${remaining}` });
            } else {
              s.steps.push({ label: "inventory consumption", status: "fail", detail: `used=${totalUsed}, remaining=${remaining}` });
            }
          }
        }
      }
    }
  }

  for (const fn of cleanup.reverse()) {
    try { await fn(); } catch { /* ignore */ }
  }

  // ---------- Tally ----------
  let pass = 0, fail = 0, skip = 0;
  for (const s of scenarios) for (const st of s.steps) {
    if (st.status === "pass") pass++;
    else if (st.status === "fail") fail++;
    else skip++;
  }

  return new Response(JSON.stringify({ prefix: PREFIX, scenarios, summary: { pass, fail, skip } }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
