import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CephAnalysis from "@/pages/CephAnalysis";

export const Route = createFileRoute("/_shell/ceph/$analysisId")({
  component: () => (
    <ProtectedRoute>
      <CephAnalysis />
    </ProtectedRoute>
  ),
});
