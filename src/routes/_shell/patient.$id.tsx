import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import PatientDetail from "@/pages/PatientDetail";

export const Route = createFileRoute("/_shell/patient/$id")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
      <PatientDetail />
    </ProtectedRoute>
  ),
});
