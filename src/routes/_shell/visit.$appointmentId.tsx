import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import VisitWorkspace from "@/pages/VisitWorkspace";

export const Route = createFileRoute("/_shell/visit/$appointmentId")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']} moduleAccess={{ coordinator: 'full', receptionist: 'read', doctor: 'full' }} >
      <VisitWorkspace />
    </ProtectedRoute>
  ),
});
