import { createFileRoute } from "@tanstack/react-router";
import { Navigate } from "@/lib/router-compat";

export const Route = createFileRoute("/_shell/inbox/all")({
  component: () => <Navigate to="/inbox?view=all" replace />,
});
