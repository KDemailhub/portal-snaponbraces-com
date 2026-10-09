import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import MyOrders from "@/pages/MyOrders";

export const Route = createFileRoute("/_shell/my-orders")({
  head: () => ({ meta: [
    { title: 'My orders | Snapon Braces' },
    { name: 'description', content: 'Your Shop orders, deliveries and private item requests in Snapon Braces.' },
    { property: 'og:title', content: 'My orders | Snapon Braces' },
    { property: 'og:description', content: 'Track your Shop orders, deliveries and item requests.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute
      allowedRoles={['admin', 'accounts', 'receptionist', 'sales', 'coordinator', 'doctor', 'clinic', 'lab', 'user']}
      requirePermission={{ module: 'storefront', action: 'view' }}
    >
      <MyOrders />
    </ProtectedRoute>
  ),
});
