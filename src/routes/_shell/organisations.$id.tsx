import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import OrganisationDetail from "@/pages/OrganisationDetail";

export const Route = createFileRoute("/_shell/organisations/$id")({
  head: () => ({
    meta: [
      { title: "Organisation detail · Admin" },
      { name: "description", content: "Profile, people, access, finance, modules and activity for one organisation, read-only." },
      { property: "og:title", content: "Organisation detail · Admin" },
      { property: "og:description", content: "Read-only tenant detail: people, access, finance, modules, activity." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute requireOrgLead>
      <OrganisationDetail />
    </ProtectedRoute>
  ),
});
