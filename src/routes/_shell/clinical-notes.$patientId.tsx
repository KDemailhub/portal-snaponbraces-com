import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ClinicalNotes from "@/pages/ClinicalNotes";

export const Route = createFileRoute("/_shell/clinical-notes/$patientId")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} moduleAccess={{ coordinator: 'read', doctor: 'full' }} >
      <ClinicalNotes />
    </ProtectedRoute>
  ),
});
