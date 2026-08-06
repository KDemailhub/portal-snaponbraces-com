import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import PlanEditor from "@/pages/PlanEditor";

export const Route = createFileRoute("/_shell/plan/$id")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} moduleAccess={{ coordinator: 'read', doctor: 'read' }}>
      <PlanEditor />
    </ProtectedRoute>
  ),
});
