import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminIdentity from "@/pages/AdminIdentity";

export const Route = createFileRoute("/_shell/admin/identity")({
  head: () => ({
    meta: [
      { title: "Unmatched names · Admin" },
      { name: "description", content: "Match typed clinic, doctor and lab names to the right records." },
      { property: "og:title", content: "Unmatched names · Admin" },
      { property: "og:description", content: "Match typed clinic, doctor and lab names to the right records." },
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
