import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CephToolGate from "@/components/ceph/CephToolGate";
import Ceph from "@/pages/Ceph";

export const Route = createFileRoute("/_shell/ceph/")({
  component: () => (
    <ProtectedRoute>
      <CephToolGate>
        <Ceph />
      </CephToolGate>
    </ProtectedRoute>
  ),
});
