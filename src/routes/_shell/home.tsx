import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import RoleHome from "@/pages/RoleHome";

export const Route = createFileRoute("/_shell/home")({
  component: () => (
    <ProtectedRoute>
      <RoleHome />
    </ProtectedRoute>
  ),
});
