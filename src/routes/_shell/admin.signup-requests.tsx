import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminSignupRequests from "@/pages/AdminSignupRequests";

export const Route = createFileRoute("/_shell/admin/signup-requests")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminSignupRequests />
    </ProtectedRoute>
  ),
});
