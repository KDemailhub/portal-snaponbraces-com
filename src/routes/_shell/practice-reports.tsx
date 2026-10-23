import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import PracticeReports from "@/pages/PracticeReports";

// No role list: the database limits each person to their own clinic and,
// unless they head it, to their own performance.
export const Route = createFileRoute("/_shell/practice-reports")({
  head: () => ({
    meta: [
      { title: "Practice reports — Snapon Braces" },
      { name: "description", content: "Doctor-wise, service-wise and monthly clinic performance." },
      { property: "og:title", content: "Practice reports — Snapon Braces" },
      { property: "og:description", content: "Doctor-wise, service-wise and monthly clinic performance." },
    ],
  }),
  component: () => (
    <ProtectedRoute>
      <PracticeReports />
    </ProtectedRoute>
  ),
});
