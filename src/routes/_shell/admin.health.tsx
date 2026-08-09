import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminHealth from "@/pages/AdminHealth";

export const Route = createFileRoute("/_shell/admin/health")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminHealth />
    </ProtectedRoute>
  ),
});
