import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ClinicalNotes from "@/pages/ClinicalNotes";
import { InvalidLinkGuard } from "@/components/InvalidLinkGuard";

export const Route = createFileRoute("/_shell/clinical-notes/$patientId")({
  component: ClinicalNotesRoute,
});

function ClinicalNotesRoute() {
  const { patientId } = Route.useParams();
  return (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} moduleAccess={{ coordinator: 'read', doctor: 'full' }} >
      <InvalidLinkGuard id={patientId} backTo="/clinical-notes" backLabel="Back to clinical">
        <ClinicalNotes />
      </InvalidLinkGuard>
    </ProtectedRoute>
  );
}
