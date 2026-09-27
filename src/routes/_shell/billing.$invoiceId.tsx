import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Billing from "@/pages/Billing";
import { InvalidLinkGuard } from "@/components/InvalidLinkGuard";

export const Route = createFileRoute("/_shell/billing/$invoiceId")({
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
