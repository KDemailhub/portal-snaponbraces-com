import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Inventory from "@/pages/Inventory";

export const Route = createFileRoute("/_shell/inventory")({
  head: () => ({ meta: [
    { title: 'Inventory & Stockrooms | Snapon Braces' },
    { name: 'description', content: 'Manage stockroom supplies, consumption and physical stock counts in Snapon Braces.' },
    { property: 'og:title', content: 'Inventory & Stockrooms | Snapon Braces' },
    { property: 'og:description', content: 'Stockroom supplies, consumption and stock counts.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute requirePermission={{ module: 'inventory', action: 'view' }} moduleAccess={{ production: 'domain', coordinator: 'full', dispatch: 'read', accounts: 'read', }} >
      <Inventory />
    </ProtectedRoute>
  ),
});
