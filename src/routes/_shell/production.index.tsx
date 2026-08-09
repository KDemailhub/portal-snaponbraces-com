import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ProductionDashboard from "@/pages/ProductionDashboard";

export const Route = createFileRoute("/_shell/production/")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent']} moduleAccess={{ production: 'full', coordinator: 'full', designer: 'domain', dispatch: 'read', accounts: 'read', customer_agent: 'read', }} >
      <ProductionDashboard />
    </ProtectedRoute>
  ),
});
