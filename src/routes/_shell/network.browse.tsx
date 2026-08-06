import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import GraphIndex from "@/pages/GraphIndex";

export const Route = createFileRoute("/_shell/network/browse")({
  component: () => (
    <ProtectedRoute>
      <GraphIndex />
    </ProtectedRoute>
  ),
});
