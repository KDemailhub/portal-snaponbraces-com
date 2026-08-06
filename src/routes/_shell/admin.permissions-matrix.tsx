import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminPermissionsMatrix from "@/pages/AdminPermissionsMatrix";

export const Route = createFileRoute("/_shell/admin/permissions-matrix")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminPermissionsMatrix />
    </ProtectedRoute>
  ),
});
