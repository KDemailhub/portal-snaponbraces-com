import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Billing from "@/pages/Billing";

export const Route = createFileRoute("/_shell/billing/new")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist']} moduleAccess={{ accounts: 'full', receptionist: 'full' }}>
      <Billing />
    </ProtectedRoute>
  ),
});
