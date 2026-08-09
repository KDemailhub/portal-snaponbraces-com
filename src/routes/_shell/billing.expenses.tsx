import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ExpensesList from "@/pages/ExpensesList";

export const Route = createFileRoute("/_shell/billing/expenses")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'coordinator']} moduleAccess={{ accounts: 'full', coordinator: 'read' }} >
      <ExpensesList />
    </ProtectedRoute>
  ),
});
