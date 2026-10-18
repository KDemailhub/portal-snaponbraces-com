import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import OrganisationDetail from "@/pages/OrganisationDetail";

export const Route = createFileRoute("/_shell/organisations/$id")({
  head: () => ({
    meta: [
      { title: "Organisation details | Snapon Braces" },
      { name: "description", content: "Organisation identity, seller configuration, people, finance and access in Snapon Braces." },
      { property: "og:title", content: "Organisation details | Snapon Braces" },
      { property: "og:description", content: "Organisation profiles, seller configuration, finance and access." },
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
