import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ConsentForms from "@/pages/ConsentForms";

export const Route = createFileRoute("/_shell/consent-forms")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']} moduleAccess={{ coordinator: 'read', receptionist: 'read', doctor: 'full' }} >
      <ConsentForms />
    </ProtectedRoute>
  ),
});
