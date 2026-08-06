import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminShareAudit from "@/pages/AdminShareAudit";

export const Route = createFileRoute("/_shell/admin/share-audit")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminShareAudit />
    </ProtectedRoute>
  ),
});
