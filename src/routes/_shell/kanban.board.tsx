import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import GlobalKanban from "@/pages/GlobalKanban";

export const Route = createFileRoute("/_shell/kanban/board")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'customer_agent', 'sales']} moduleAccess={{ coordinator: 'full', customer_agent: 'read', sales: 'read' }} >
      <GlobalKanban />
    </ProtectedRoute>
  ),
});
