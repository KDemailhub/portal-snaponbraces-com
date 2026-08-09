import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CaseNetwork from "@/pages/CaseNetwork";

export const Route = createFileRoute("/_shell/network/$patientId")({
  component: () => (
    <ProtectedRoute>
      <CaseNetwork />
    </ProtectedRoute>
  ),
});
