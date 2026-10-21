import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import BillingList from "@/pages/BillingList";

export const Route = createFileRoute("/_shell/billing/")({
  head: () => ({ meta: [
    { title: 'Billing | Snapon Braces' },
    { name: 'description', content: 'Manage Snapon Braces invoices and review payment balances.' },
    { property: 'og:title', content: 'Billing | Snapon Braces' },
    { property: 'og:description', content: 'Invoices, payment balances and billing records.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'receptionist', 'lab', 'clinic', 'doctor', 'user']} moduleAccess={{ accounts: 'full', sales: 'read', coordinator: 'read', customer_agent: 'read', receptionist: 'read', lab: 'read', clinic: 'read', doctor: 'read', user: 'read', }} >
      <BillingList />
    </ProtectedRoute>
  ),
});
