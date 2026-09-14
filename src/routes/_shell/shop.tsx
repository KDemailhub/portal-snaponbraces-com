import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Shop from "@/pages/Shop";

export const Route = createFileRoute("/_shell/shop")({
  component: () => (
    <ProtectedRoute
      allowedRoles={['admin', 'accounts', 'receptionist', 'sales', 'coordinator', 'doctor', 'clinic', 'lab', 'user']}
      requirePermission={{ module: 'storefront', action: 'view' }}
    >
      <Shop />
    </ProtectedRoute>
  ),
});
