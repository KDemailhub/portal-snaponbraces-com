import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminRolePermissions from "@/pages/AdminRolePermissions";

export const Route = createFileRoute("/_shell/admin/roles")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminRolePermissions />
    </ProtectedRoute>
  ),
});
