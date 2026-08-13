import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminIdentity from "@/pages/AdminIdentity";

export const Route = createFileRoute("/_shell/admin/identity")({
  head: () => ({
    meta: [
      { title: "Identity links · Admin" },
      { name: "description", content: "Review and resolve clinic, doctor and lab references that do not yet point at a real record." },
      { property: "og:title", content: "Identity links · Admin" },
      { property: "og:description", content: "Resolve unlinked clinic, doctor and lab references." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminIdentity />
    </ProtectedRoute>
  ),
});
