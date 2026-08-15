import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Organisations from "@/pages/Organisations";

export const Route = createFileRoute("/_shell/organisations/")({
  head: () => ({
    meta: [
      { title: "Organisations · Admin" },
      { name: "description", content: "Every tenant in this deployment, with the modules each organisation has enabled." },
      { property: "og:title", content: "Organisations · Admin" },
      { property: "og:description", content: "Read-only view of tenants and their enabled modules." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute requireOrgLead>
      <Organisations />
    </ProtectedRoute>
  ),
});
