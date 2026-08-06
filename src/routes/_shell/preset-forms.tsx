import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import PresetForms from "@/pages/PresetForms";

export const Route = createFileRoute("/_shell/preset-forms")({
  component: () => (
    <ProtectedRoute requireAdmin>
      <PresetForms />
    </ProtectedRoute>
  ),
});
