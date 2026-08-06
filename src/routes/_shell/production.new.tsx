import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ProductionJobEntry from "@/pages/ProductionJobEntry";

export const Route = createFileRoute("/_shell/production/new")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'production', 'coordinator']}>
      <ProductionJobEntry />
    </ProtectedRoute>
  ),
});
