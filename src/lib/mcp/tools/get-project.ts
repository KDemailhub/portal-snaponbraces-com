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
    if (project.error) return errorResult(project.error.message);
    if (!project.data) return errorResult("Project not found or not accessible.");

    const [notes, plans, appts, invs] = await Promise.all([
      supabase
        .from("patient_notes")
        .select("id, body, tags, created_at")
        .eq("patient_id", project_id)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("treatment_plans")
        .select("id, title, status, created_at")
        .eq("patient_id", project_id)
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("appointments")
        .select("id, title, start_at, status")
        .eq("patient_id", project_id)
        .order("start_at", { ascending: false })
        .limit(10),
      supabase
        .from("invoices")
        .select("id, invoice_number, status, total, currency, created_at")
        .eq("patient_id", project_id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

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