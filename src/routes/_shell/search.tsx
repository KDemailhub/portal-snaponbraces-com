import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import GlobalSearch from "@/pages/GlobalSearch";

export const Route = createFileRoute("/_shell/search")({
  component: () => (
    <ProtectedRoute>
      <GlobalSearch />
    </ProtectedRoute>
  ),
});
