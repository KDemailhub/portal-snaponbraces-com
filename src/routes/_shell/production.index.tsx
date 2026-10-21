import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ProductionDashboard from "@/pages/ProductionDashboard";

export const Route = createFileRoute("/_shell/production/")({
  head: () => ({ meta: [
    { title: 'Production & Dispatch | Snapon Braces' },
    { name: 'description', content: 'Track Snapon Braces production jobs, shipments and verified deliveries.' },
    { property: 'og:title', content: 'Production & Dispatch | Snapon Braces' },
    { property: 'og:description', content: 'Production jobs, shipments and verified deliveries in your workspace.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent']} moduleAccess={{ production: 'full', coordinator: 'full', designer: 'domain', dispatch: 'read', accounts: 'read', customer_agent: 'read', }} >
      <ProductionDashboard />
    </ProtectedRoute>
  ),
});
