import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminHealth from "@/pages/AdminHealth";

export const Route = createFileRoute("/_shell/admin/health")({
  head: () => ({ meta: [
    { title: 'System Health | Snapon Braces' },
    { name: 'description', content: 'Administrator system health, access coverage and test-record review for Snapon Braces.' },
    { property: 'og:title', content: 'System Health | Snapon Braces' },
    { property: 'og:description', content: 'Snapon Braces administrator health and readiness checks.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute requireAdmin>
      <AdminHealth />
    </ProtectedRoute>
  ),
});
