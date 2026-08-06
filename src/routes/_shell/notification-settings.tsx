import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import NotificationSettings from "@/pages/NotificationSettings";

export const Route = createFileRoute("/_shell/notification-settings")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <NotificationSettings />
    </ProtectedRoute>
  ),
});
