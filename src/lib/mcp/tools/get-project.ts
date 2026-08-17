import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, notAuthenticated, errorResult } from "../supabase";

export default defineTool({
  name: "get_project",
  title: "Get project details",
  description:
    "Fetch one project (patient/case) with its recent notes, treatment plans, appointments and invoices.",
  inputSchema: {
    project_id: z.string().uuid().describe("The project (patient) id."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ project_id }, ctx) => {
    if (!ctx.isAuthenticated()) return notAuthenticated();
    const supabase = supabaseForUser(ctx);

    const project = await supabase
      .from("patients")
      .select(
        "id, patient_name, patient_id_label, doctor_name, clinic_name, lab_name, company_name, contact_email, contact_phone, patient_age, patient_sex, created_at",
      )
      .eq("id", project_id)
      .maybeSingle();
    if (project.error) return errorResult(`project: ${project.error.message}`);
    if (!project.data) return errorResult("Project not found or not accessible.");

    // treatment_plans has no patient_id — it hangs off phases.patient_id.
    const phases = await supabase
      .from("phases")
      .select("id")
      .eq("patient_id", project_id)
      .eq("is_deleted", false)
      .limit(200);
    if (phases.error) return errorResult(`phases: ${phases.error.message}`);
    const phaseIds = (phases.data ?? []).map((p) => p.id);

    const [notes, plans, appts, invs] = await Promise.all([
      supabase
        .from("patient_notes")
        .select("id, body, tags, created_at")
        .eq("patient_id", project_id)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(10),
      phaseIds.length
        ? supabase
            .from("treatment_plans")
            .select("id, phase_id, plan_name, status, plan_date, is_finalized, created_at")
            .in("phase_id", phaseIds)
            .eq("is_deleted", false)
            .order("created_at", { ascending: false })
            .limit(10)
        : Promise.resolve({ data: [], error: null } as const),
      supabase
        .from("appointments")
        .select("id, type, status, appointment_date, start_time, end_time, provider_name")
        .eq("patient_id", project_id)
        .eq("is_deleted", false)
        .order("appointment_date", { ascending: false })
        .limit(10),
      supabase
        .from("invoices")
        .select(
          "id, invoice_number, display_id, status, amount_usd, amount_base, balance_due, currency_local, is_locked, created_at",
        )
        .eq("patient_id", project_id)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    // Never convert a query error into an empty array: an empty clinical list
    // reads as "there is nothing", which is misleading on a patient record.
    for (const [section, res] of [
      ["notes", notes],
      ["treatment_plans", plans],
      ["appointments", appts],
      ["invoices", invs],
    ] as const) {
      if (res.error) return errorResult(`${section}: ${res.error.message}`);
    }

    const payload = {
      project: project.data,
      notes: notes.data ?? [],
      treatment_plans: plans.data ?? [],
      appointments: appts.data ?? [],
      invoices: invs.data ?? [],
    };
    return {
      content: [{ type: "text", text: JSON.stringify(payload) }],
      structuredContent: payload,
    };
  },
});
