import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import PatientLedger from "@/pages/PatientLedger";

export const Route = createFileRoute("/_shell/kanban/")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'customer_agent', 'sales', 'doctor', 'receptionist', 'accounts']} >
      <PatientLedger />
    </ProtectedRoute>
  ),
});
