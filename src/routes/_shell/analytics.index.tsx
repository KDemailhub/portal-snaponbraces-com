import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Analytics from "@/pages/Analytics";

export const Route = createFileRoute("/_shell/analytics/")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'coordinator']} moduleAccess={{ accounts: 'full', coordinator: 'read' }} >
      <Analytics />
    </ProtectedRoute>
  ),
});
