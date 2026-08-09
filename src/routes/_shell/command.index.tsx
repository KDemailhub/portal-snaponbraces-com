import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CommandHub from "@/pages/CommandHub";

export const Route = createFileRoute("/_shell/command/")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'production', 'designer', 'dispatch', 'accounts', 'receptionist', 'lab', 'clinic', 'user']}>
      <CommandHub />
    </ProtectedRoute>
  ),
});
