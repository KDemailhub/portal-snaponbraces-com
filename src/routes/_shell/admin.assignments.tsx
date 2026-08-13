import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Step 7 — Admin → Assignments has been folded into Organisations → People,
 * which shows each person's assignment AND how many projects it actually
 * resolves to. This route only exists so old links and bookmarks land there.
 */
export const Route = createFileRoute("/_shell/admin/assignments")({
  beforeLoad: () => {
    throw redirect({ to: "/organisations" });
  },
});