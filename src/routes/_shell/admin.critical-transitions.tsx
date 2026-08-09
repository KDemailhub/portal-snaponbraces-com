import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminCriticalTransitions from "@/pages/AdminCriticalTransitions";

export const Route = createFileRoute("/_shell/admin/critical-transitions")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminCriticalTransitions />
    </ProtectedRoute>
  ),
});
