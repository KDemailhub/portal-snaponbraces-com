import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CaseGraph from "@/pages/CaseGraph";
import { InvalidLinkGuard } from "@/components/InvalidLinkGuard";

export const Route = createFileRoute("/_shell/case/$patientId")({
  component: CaseRoute,
});

function CaseRoute() {
  const { patientId } = Route.useParams();
  return (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
      <InvalidLinkGuard id={patientId} backTo="/patients" backLabel="Back to projects">
        <CaseGraph />
      </InvalidLinkGuard>
    </ProtectedRoute>
  );
}
