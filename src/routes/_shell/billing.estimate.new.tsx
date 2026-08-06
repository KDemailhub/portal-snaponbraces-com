import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import EstimateBuilder from "@/pages/EstimateBuilder";

export const Route = createFileRoute("/_shell/billing/estimate/new")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales']}>
      <EstimateBuilder />
    </ProtectedRoute>
  ),
});
