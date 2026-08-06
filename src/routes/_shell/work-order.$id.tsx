import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import WorkOrderDetail from "@/pages/WorkOrderDetail";

export const Route = createFileRoute("/_shell/work-order/$id")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'production', 'designer', 'lab', 'clinic', 'user']}>
      <WorkOrderDetail />
    </ProtectedRoute>
  ),
});
