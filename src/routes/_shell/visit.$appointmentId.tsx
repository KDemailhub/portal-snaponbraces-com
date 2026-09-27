import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import VisitWorkspace from "@/pages/VisitWorkspace";
import { InvalidLinkGuard } from "@/components/InvalidLinkGuard";

export const Route = createFileRoute("/_shell/visit/$appointmentId")({
  component: VisitRoute,
});

function VisitRoute() {
  const { appointmentId } = Route.useParams();
  return (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']} moduleAccess={{ coordinator: 'full', receptionist: 'read', doctor: 'full' }} >
      <InvalidLinkGuard id={appointmentId} backTo="/appointments" backLabel="Back to appointments">
        <VisitWorkspace />
      </InvalidLinkGuard>
    </ProtectedRoute>
  );
}
