import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CRMHub from "@/pages/CRMHub";

function CRMHubPage() {
  // /crm?kind=vendor deep link — the sidebar "Vendors" entry opens the hub
  // pre-filtered to vendor entities.
  const { kind } = Route.useSearch() as { kind?: string };
  return <CRMHub initialTypeFilter={kind} />;
}

export const Route = createFileRoute("/_shell/crm")({
  validateSearch: (search: Record<string, unknown>) => ({
    kind: typeof search.kind === "string" ? search.kind : undefined,
  }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'sales', 'customer_agent', 'coordinator']} moduleAccess={{ sales: 'full', customer_agent: 'read', coordinator: 'read' }} >
      <CRMHubPage />
    </ProtectedRoute>
  ),
});
