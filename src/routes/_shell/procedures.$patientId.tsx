import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ProcedureExecution from "@/pages/ProcedureExecution";

export const Route = createFileRoute("/_shell/procedures/$patientId")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} moduleAccess={{ coordinator: 'read', doctor: 'full' }} >
      <ProcedureExecution />
    </ProtectedRoute>
  ),
});
