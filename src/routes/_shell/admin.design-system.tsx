import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminDesignSystem from "@/pages/AdminDesignSystem";

export const Route = createFileRoute("/_shell/admin/design-system")({
  head: () => ({
    meta: [
      { title: "Interface Rules · Snapon Braces" },
      { name: "description", content: "The one vocabulary for state, depth, actions and messages used across the portal." },
      { property: "og:title", content: "Interface Rules · Snapon Braces" },
      { property: "og:description", content: "Field states, section depth, action rows, notices and reference chips in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminDesignSystem />
    </ProtectedRoute>
  ),
});
