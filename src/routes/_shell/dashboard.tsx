import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Dashboard from "@/pages/Dashboard";

export const Route = createFileRoute("/_shell/dashboard")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'accounts', 'lab', 'clinic', 'user']}>
      <Dashboard />
    </ProtectedRoute>
  ),
});
