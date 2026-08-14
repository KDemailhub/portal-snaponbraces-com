import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import FinancialDashboard from "@/pages/FinancialDashboard";

export const Route = createFileRoute("/_shell/finance/")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'coordinator']} moduleAccess={{ accounts: 'full', coordinator: 'read' }} >
      <FinancialDashboard />
    </ProtectedRoute>
  ),
});
