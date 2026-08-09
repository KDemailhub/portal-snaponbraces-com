import { createFileRoute } from "@tanstack/react-router";
import { Navigate } from "@/lib/router-compat";

export const Route = createFileRoute("/_shell/inbox/next")({
  component: () => <Navigate to="/inbox?view=next" replace />,
});
