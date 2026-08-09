import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Settings from "@/pages/Settings";

export const Route = createFileRoute("/_shell/settings")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <Settings />
    </ProtectedRoute>
  ),
});
