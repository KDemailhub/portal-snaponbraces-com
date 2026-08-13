import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, notAuthenticated, errorResult } from "../supabase";

export default defineTool({
  name: "search_projects",
  title: "Search projects",
  description:
    "Search projects (patients/cases) you have access to by name, label, doctor, clinic, lab or company.",
  inputSchema: {
    query: z.string().trim().min(1).describe("Text to search for."),
    limit: z.number().int().min(1).max(50).optional().describe("Max results (default 10)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return notAuthenticated();
    const supabase = supabaseForUser(ctx);
    const q = query.replace(/[%,()]/g, " ").trim();
    const { data, error } = await supabase
      .from("patients")
      .select(
        "id, patient_name, patient_id_label, doctor_name, clinic_name, lab_name, company_name, patient_age, patient_sex, created_at",
      )
      .or(
        [
          `patient_name.ilike.%${q}%`,
          `patient_id_label.ilike.%${q}%`,
          `doctor_name.ilike.%${q}%`,
          `clinic_name.ilike.%${q}%`,
          `lab_name.ilike.%${q}%`,
          `company_name.ilike.%${q}%`,
        ].join(","),
      )
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(limit ?? 10);
    if (error) return errorResult(error.message);
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? []) }],
      structuredContent: { projects: data ?? [] },
    };
  },
});