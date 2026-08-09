import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Tools from "@/pages/Tools";

export const Route = createFileRoute("/_shell/tools/")({
  component: () => (
    <ProtectedRoute>
      <Tools />
    </ProtectedRoute>
  ),
});
