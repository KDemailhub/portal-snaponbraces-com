import { auth, defineMcp } from "@lovable.dev/mcp-js";
import searchProjects from "./tools/search-projects";
import getProject from "./tools/get-project";
import listInbox from "./tools/list-inbox";
import listUpcomingAppointments from "./tools/list-upcoming-appointments";
import addProjectNote from "./tools/add-project-note";

// The OAuth issuer must be the direct Supabase host; the project ref is the
// only value that survives publish unchanged.
const projectRef = import.meta.env['VITE_SUPABASE_PROJECT_ID'] ?? "project-ref-unset";

export default defineMcp({
  name: "snaponbraces",
  title: "snaponbraces",
  version: "0.1.0",
  instructions:
    "Tools for the snaponbraces dental practice portal. Use `search_projects` to find a project (patient/case), `get_project` for its notes, plans, appointments and invoices, `list_inbox` for your actionable items, `list_upcoming_appointments` for the schedule, and `add_project_note` to record a note. All tools act as the signed-in user and respect their access rights.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
    // TEMPORARY: allow direct Supabase session-token verification during final
    // external smoke-test. Revert to true (default) immediately after verification.
    requireOAuthClientClaim: false,
  }),
  tools: [searchProjects, getProject, listInbox, listUpcomingAppointments, addProjectNote],
});