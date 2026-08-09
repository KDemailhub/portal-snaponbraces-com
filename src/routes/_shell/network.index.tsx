import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import GlobalNetwork from "@/pages/GlobalNetwork";

export const Route = createFileRoute("/_shell/network/")({
  component: () => (
    <ProtectedRoute>
      <GlobalNetwork />
    </ProtectedRoute>
  ),
});
