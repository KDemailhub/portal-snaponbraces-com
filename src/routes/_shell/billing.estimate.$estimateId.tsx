import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import EstimateBuilder from "@/pages/EstimateBuilder";

export const Route = createFileRoute("/_shell/billing/estimate/$estimateId")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales', 'coordinator']}>
      <EstimateBuilder />
    </ProtectedRoute>
  ),
});
