import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CaseSubmission from "@/pages/CaseSubmission";

export const Route = createFileRoute("/_shell/case-submission/$id")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
      <CaseSubmission />
    </ProtectedRoute>
  ),
});
