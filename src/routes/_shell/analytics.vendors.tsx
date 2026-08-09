import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import VendorPerformance from "@/pages/VendorPerformance";

export const Route = createFileRoute("/_shell/analytics/vendors")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'coordinator']}>
      <VendorPerformance />
    </ProtectedRoute>
  ),
});
