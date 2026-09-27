import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Layout from "@/components/Layout";
import { useOfflineWarmup } from "@/hooks/useOfflineWarmup";
import { PerformerPickerHost } from "@/lib/performer";

export const Route = createFileRoute("/_shell")({
  component: ShellLayout,
});

function ShellLayout() {
  // Tier C warm-up: fills the allow-listed offline snapshots once per session,
  // while online, so an installed app opened without a network still shows the
  // reader their own work. No-ops during impersonation and while offline.
  useOfflineWarmup();
  return (
    <ProtectedRoute>
      <Layout />
      <PerformerPickerHost />
    </ProtectedRoute>
  );
}
