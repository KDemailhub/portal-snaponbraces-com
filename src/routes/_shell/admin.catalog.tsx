import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminCatalogIO from "@/pages/AdminCatalogIO";

export const Route = createFileRoute("/_shell/admin/catalog")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminCatalogIO />
    </ProtectedRoute>
  ),
});
