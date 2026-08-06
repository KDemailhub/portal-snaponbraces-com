import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CaseGraph from "@/pages/CaseGraph";

export const Route = createFileRoute("/_shell/graph/$patientId")({
  component: () => (
    <ProtectedRoute>
      <CaseGraph />
    </ProtectedRoute>
  ),
});
