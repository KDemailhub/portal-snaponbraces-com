import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Storefront from "@/pages/Storefront";

export const Route = createFileRoute("/_shell/storefront")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales']}>
      <Storefront />
    </ProtectedRoute>
  ),
});
