import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Billing from "@/pages/Billing";
import { InvalidLinkGuard } from "@/components/InvalidLinkGuard";

export const Route = createFileRoute("/_shell/billing/$invoiceId")({
  head: () => ({ meta: [
    { title: 'Invoice | Snapon Braces' },
    { name: 'description', content: 'Review your Snapon Braces invoice, payments and outstanding balance.' },
    { property: 'og:title', content: 'Invoice | Snapon Braces' },
    { property: 'og:description', content: 'Invoice details, recorded payments and outstanding balance.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: BillingInvoiceRoute,
});

function BillingInvoiceRoute() {
  const { invoiceId } = Route.useParams();
  return (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'receptionist', 'lab', 'clinic', 'doctor', 'user']} moduleAccess={{ accounts: 'full', sales: 'read', coordinator: 'read', customer_agent: 'read', receptionist: 'read', lab: 'read', clinic: 'read', doctor: 'read', user: 'read', }} >
      <InvalidLinkGuard id={invoiceId} backTo="/billing" backLabel="Back to billing">
        <Billing />
      </InvalidLinkGuard>
    </ProtectedRoute>
  );
}
