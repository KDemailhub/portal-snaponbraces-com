import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Billing from "@/pages/Billing";

export const Route = createFileRoute("/_shell/billing/$invoiceId")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'receptionist', 'lab', 'clinic', 'doctor', 'user']} moduleAccess={{ accounts: 'full', sales: 'read', coordinator: 'read', customer_agent: 'read', receptionist: 'read', lab: 'read', clinic: 'read', doctor: 'read', user: 'read', }} >
      <Billing />
    </ProtectedRoute>
  ),
});
