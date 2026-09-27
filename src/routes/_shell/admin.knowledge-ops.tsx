import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminKnowledgeOps from "@/pages/AdminKnowledgeOps";

export const Route = createFileRoute("/_shell/admin/knowledge-ops")({
  component: () => (
    // Internal AI guidance and retrieval diagnostics — platform administrators
    // only. The server re-checks the internal-AI right on every call.
    <ProtectedRoute requireAdmin>
      <AdminKnowledgeOps />
    </ProtectedRoute>
  ),
});
