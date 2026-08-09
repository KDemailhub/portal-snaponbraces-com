import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Layout from "@/components/Layout";

export const Route = createFileRoute("/_shell")({
  component: () => (
    <ProtectedRoute>
      <Layout />
    </ProtectedRoute>
  ),
});
