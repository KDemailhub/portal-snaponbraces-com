import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import DispatchDashboard from "@/pages/DispatchDashboard";

export const Route = createFileRoute("/_shell/dispatch")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'dispatch', 'coordinator', 'production', 'accounts', 'customer_agent']} moduleAccess={{ dispatch: 'full', coordinator: 'full', production: 'read', accounts: 'read', customer_agent: 'read', }} >
      <DispatchDashboard />
    </ProtectedRoute>
  ),
});
