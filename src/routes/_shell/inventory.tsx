import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Inventory from "@/pages/Inventory";

export const Route = createFileRoute("/_shell/inventory")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'production', 'coordinator', 'dispatch', 'accounts']} moduleAccess={{ production: 'domain', coordinator: 'full', dispatch: 'read', accounts: 'read', }} >
      <Inventory />
    </ProtectedRoute>
  ),
});
