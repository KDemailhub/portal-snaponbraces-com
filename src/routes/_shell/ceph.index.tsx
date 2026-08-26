import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Ceph from "@/pages/Ceph";

export const Route = createFileRoute("/_shell/ceph/")({
  component: () => (
    <ProtectedRoute>
      <Ceph />
    </ProtectedRoute>
  ),
});
