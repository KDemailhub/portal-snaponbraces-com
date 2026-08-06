import { createFileRoute } from "@tanstack/react-router";
import { Navigate } from "@/lib/router-compat";

export const Route = createFileRoute("/_shell/client-dashboard")({
  component: () => <Navigate to="/home" replace />,
});
