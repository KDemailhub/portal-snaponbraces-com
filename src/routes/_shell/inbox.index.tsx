import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Inbox from "@/pages/Inbox";

export const Route = createFileRoute("/_shell/inbox/")({
  component: () => (
    <ProtectedRoute>
      <Inbox />
    </ProtectedRoute>
  ),
});
