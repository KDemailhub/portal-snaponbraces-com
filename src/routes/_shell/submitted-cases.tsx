import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import SubmittedCases from "@/pages/SubmittedCases";

export const Route = createFileRoute("/_shell/submitted-cases")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
      <SubmittedCases />
    </ProtectedRoute>
  ),
});
