import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ReceiptsList from "@/pages/ReceiptsList";

export const Route = createFileRoute("/_shell/billing/receipts")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'coordinator', 'lab', 'clinic', 'doctor', 'user']} moduleAccess={{ accounts: 'full', coordinator: 'read', lab: 'read', clinic: 'read', doctor: 'read', user: 'read', }} >
      <ReceiptsList />
    </ProtectedRoute>
  ),
});
