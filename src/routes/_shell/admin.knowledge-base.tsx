import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import KnowledgeBase from "@/pages/KnowledgeBase";

export const Route = createFileRoute("/_shell/admin/knowledge-base")({
  component: () => (
    // Anyone with a knowledge right may open the library; what they can DO
    // inside is decided per action, and every write is re-checked server-side.
    <ProtectedRoute requirePermission={{ module: 'knowledge', action: 'view' }}>
      <KnowledgeBase />
    </ProtectedRoute>
  ),
});
