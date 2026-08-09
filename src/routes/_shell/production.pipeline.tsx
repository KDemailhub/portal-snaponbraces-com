import { createFileRoute } from "@tanstack/react-router";
import { Navigate } from "@/lib/router-compat";

export const Route = createFileRoute("/_shell/production/pipeline")({
  component: () => <Navigate to="/production?view=kanban" replace />,
});
