import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import TeamManagement from "@/pages/TeamManagement";

export const Route = createFileRoute("/_shell/team")({
  component: () => (
    <ProtectedRoute requirePermission={{ module: 'settings', action: 'administer' }}>
      <TeamManagement />
    </ProtectedRoute>
  ),
});
