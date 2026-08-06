import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminArchives from "@/pages/AdminArchives";

export const Route = createFileRoute("/_shell/archives")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminArchives />
    </ProtectedRoute>
  ),
});
