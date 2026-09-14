import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import MyOrders from "@/pages/MyOrders";

export const Route = createFileRoute("/_shell/my-orders")({
  component: () => (
    <ProtectedRoute
      allowedRoles={['admin', 'accounts', 'receptionist', 'sales', 'coordinator', 'doctor', 'clinic', 'lab', 'user']}
      requirePermission={{ module: 'storefront', action: 'view' }}
    >
      <MyOrders />
    </ProtectedRoute>
  ),
});
