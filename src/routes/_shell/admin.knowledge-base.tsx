import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminKnowledgeBase from "@/pages/AdminKnowledgeBase";

export const Route = createFileRoute("/_shell/admin/knowledge-base")({
  component: () => (
    <ProtectedRoute requirePermission={{ module: 'knowledge', action: 'administer' }}>
      <AdminKnowledgeBase />
    </ProtectedRoute>
  ),
});
