import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import EstimatesList from "@/pages/EstimatesList";

export const Route = createFileRoute("/_shell/billing/estimates")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales', 'coordinator']}>
      <EstimatesList />
    </ProtectedRoute>
  ),
});
