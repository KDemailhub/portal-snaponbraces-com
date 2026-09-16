import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import GlobalAssets from "@/pages/GlobalAssets";

export const Route = createFileRoute("/_shell/assets")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'production', 'designer', 'customer_agent', 'lab', 'clinic', 'doctor', 'user']} moduleAccess={{ coordinator: 'full', production: 'domain', designer: 'domain', customer_agent: 'domain', lab: 'read', clinic: 'read', doctor: 'read', user: 'read', }} >
      <GlobalAssets />
    </ProtectedRoute>
  ),
});
