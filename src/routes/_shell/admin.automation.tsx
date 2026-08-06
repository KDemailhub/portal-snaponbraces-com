import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminAutomation from "@/pages/AdminAutomation";

export const Route = createFileRoute("/_shell/admin/automation")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminAutomation />
    </ProtectedRoute>
  ),
});
