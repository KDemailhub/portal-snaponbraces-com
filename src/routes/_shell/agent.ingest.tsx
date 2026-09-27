import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The separate Knowledge Engine ingestion page is retired: the engine is
 * internal machinery, not a second library. Old bookmarks land on the one
 * governed Knowledge Base instead.
 */
export const Route = createFileRoute("/_shell/agent/ingest")({
  beforeLoad: () => {
    throw redirect({ to: '/admin/knowledge-base' });
  },
});
