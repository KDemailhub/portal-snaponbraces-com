import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CephToolGate from "@/components/ceph/CephToolGate";
import CephAnalysis from "@/pages/CephAnalysis";

export const Route = createFileRoute("/_shell/ceph/$analysisId")({
  component: () => (
    <ProtectedRoute>
      <CephToolGate>
        <CephAnalysis />
      </CephToolGate>
    </ProtectedRoute>
  ),
});
