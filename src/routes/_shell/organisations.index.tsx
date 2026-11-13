import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Organisations from "@/pages/Organisations";

export const Route = createFileRoute("/_shell/organisations/")({
  head: () => ({
    meta: [
      { title: "Organisations · Admin" },
      { name: "description", content: "Every clinic, lab and company, and the features each one uses." },
      { property: "og:title", content: "Organisations · Admin" },
      { property: "og:description", content: "Organisations and the features each one has turned on." },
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
