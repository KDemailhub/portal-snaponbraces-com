import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ToolViewer from "@/pages/ToolViewer";

export const Route = createFileRoute("/_shell/tools/$slug")({
  component: () => (
    <ProtectedRoute>
      <ToolViewer />
    </ProtectedRoute>
  ),
});
