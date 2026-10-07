import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Shop from "@/pages/Shop";

export const Route = createFileRoute("/_shell/shop")({
  head: () => ({ meta: [
    { title: 'Shop | Snapon Braces' },
    { name: 'description', content: 'Browse dental supplies and submit orders or item requests in Snapon Braces.' },
    { property: 'og:title', content: 'Shop | Snapon Braces' },
    { property: 'og:description', content: 'Dental supplies, orders and private item requests.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute
      allowedRoles={['admin', 'accounts', 'receptionist', 'sales', 'coordinator', 'doctor', 'clinic', 'lab', 'user']}
      requirePermission={{ module: 'storefront', action: 'view' }}
    >
      <Shop />
    </ProtectedRoute>
  ),
});
