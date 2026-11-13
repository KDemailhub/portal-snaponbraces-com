import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import WorkspaceSetup from "@/pages/WorkspaceSetup";

export const Route = createFileRoute("/_shell/workspace-setup")({
  head: () => ({
    meta: [
      { title: "Organisations & Team · Snapon Braces" },
      { name: "description", content: "Set up an organisation, appoint its owner, invite its people and grant their access — in one place." },
      { property: "og:title", content: "Organisations & Team · Snapon Braces" },
      { property: "og:description", content: "Organisations, people, access, records and identity links in one surface." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute requireOrgLead>
      <WorkspaceSetup />
    </ProtectedRoute>
  ),
});
