import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, notAuthenticated, errorResult } from "../supabase";

export default defineTool({
  name: "list_upcoming_appointments",
  title: "List upcoming appointments",
  description: "List upcoming appointments you have access to, optionally limited to one project.",
  inputSchema: {
    project_id: z.string().uuid().optional().describe("Optional project (patient) id filter."),
    days_ahead: z.number().int().min(1).max(180).optional().describe("Window in days (default 14)."),
    limit: z.number().int().min(1).max(100).optional().describe("Max results (default 25)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ project_id, days_ahead, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return notAuthenticated();
    const supabase = supabaseForUser(ctx);
    const now = new Date();
    const until = new Date(now.getTime() + (days_ahead ?? 14) * 86400000);
    let query = supabase
      .from("appointments")
      .select("id, patient_id, title, start_at, end_at, status, appointment_type")
      .gte("start_at", now.toISOString())
      .lte("start_at", until.toISOString())
      .order("start_at", { ascending: true })
      .limit(limit ?? 25);
    if (project_id) query = query.eq("patient_id", project_id);
    const { data, error } = await query;
    if (error) return errorResult(error.message);
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? []) }],
      structuredContent: { appointments: data ?? [] },
    };
  },
});