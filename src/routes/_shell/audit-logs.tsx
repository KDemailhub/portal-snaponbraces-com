import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AuditLogs from "@/pages/AuditLogs";

export const Route = createFileRoute("/_shell/audit-logs")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'production', 'designer', 'dispatch', 'accounts', 'customer_agent']} moduleAccess={{ coordinator: 'domain', production: 'domain', designer: 'domain', dispatch: 'domain', accounts: 'domain', customer_agent: 'domain', }} >
      <AuditLogs />
    </ProtectedRoute>
  ),
});
