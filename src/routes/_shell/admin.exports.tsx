import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminExports from "@/pages/AdminExports";

export const Route = createFileRoute("/_shell/admin/exports")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminExports />
    </ProtectedRoute>
  ),
});
