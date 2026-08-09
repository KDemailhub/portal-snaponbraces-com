import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Messages from "@/pages/Messages";

export const Route = createFileRoute("/_shell/messages")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
      <Messages />
    </ProtectedRoute>
  ),
});
