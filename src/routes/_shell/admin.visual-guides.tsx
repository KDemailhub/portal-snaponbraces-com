import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminVisualGuides from "@/pages/AdminVisualGuides";

export const Route = createFileRoute("/_shell/admin/visual-guides")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminVisualGuides />
    </ProtectedRoute>
  ),
});
