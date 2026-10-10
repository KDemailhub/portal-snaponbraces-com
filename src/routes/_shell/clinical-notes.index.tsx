import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ClinicalNotesIndex from "@/pages/ClinicalNotesIndex";

export const Route = createFileRoute("/_shell/clinical-notes/")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} requirePermission={{ module: 'clinical', action: 'view' }}>
      <ClinicalNotesIndex />
    </ProtectedRoute>
  ),
});
