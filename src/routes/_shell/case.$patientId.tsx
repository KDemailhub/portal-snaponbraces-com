import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CaseGraph from "@/pages/CaseGraph";

export const Route = createFileRoute("/_shell/case/$patientId")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
      <CaseGraph />
    </ProtectedRoute>
  ),
});
