import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, notAuthenticated, errorResult } from "../supabase";

export default defineTool({
  name: "add_project_note",
  title: "Add a project note",
  description: "Add a note to a project (patient/case) timeline as the signed-in user.",
  inputSchema: {
    project_id: z.string().uuid().describe("The project (patient) id."),
    body: z.string().trim().min(1).max(5000).describe("Note text."),
    tags: z.array(z.string().trim().min(1)).max(10).optional().describe("Optional tags."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ project_id, body, tags }, ctx) => {
    if (!ctx.isAuthenticated()) return notAuthenticated();
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase
      .from("patient_notes")
      .insert({
        patient_id: project_id,
        author_id: ctx.getUserId(),
        body,
        tags: tags ?? [],
        source: "mcp",
      })
      .select("id, patient_id, body, created_at")
      .maybeSingle();
    if (error) return errorResult(error.message);
    return {
      content: [{ type: "text", text: JSON.stringify(data) }],
      structuredContent: { note: data },
    };
  },
});