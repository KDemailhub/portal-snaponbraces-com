import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminDataQuality from "@/pages/AdminDataQuality";

export const Route = createFileRoute("/_shell/admin/data-quality")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminDataQuality />
    </ProtectedRoute>
  ),
});
