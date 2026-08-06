import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ToolsLibrary from "@/pages/ToolsLibrary";

export const Route = createFileRoute("/_shell/admin/tools")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <ToolsLibrary />
    </ProtectedRoute>
  ),
});
