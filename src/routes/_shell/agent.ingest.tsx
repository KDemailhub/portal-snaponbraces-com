import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AgentIngest from "@/pages/AgentIngest";

export const Route = createFileRoute("/_shell/agent/ingest")({
  component: () => (
    <ProtectedRoute requirePermission={{ module: 'knowledge', action: 'administer' }}>
      <AgentIngest />
    </ProtectedRoute>
  ),
});
