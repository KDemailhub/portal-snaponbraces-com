import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminAIUsage from "@/pages/AdminAIUsage";

export const Route = createFileRoute("/_shell/admin/ai-usage")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminAIUsage />
    </ProtectedRoute>
  ),
});
