import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CRMHub from "@/pages/CRMHub";

export const Route = createFileRoute("/_shell/crm")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'sales', 'customer_agent', 'coordinator']} moduleAccess={{ sales: 'full', customer_agent: 'read', coordinator: 'read' }} >
      <CRMHub />
    </ProtectedRoute>
  ),
});
