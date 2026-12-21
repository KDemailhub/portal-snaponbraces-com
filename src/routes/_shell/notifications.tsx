import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Notifications from "@/pages/Notifications";

export const Route = createFileRoute("/_shell/notifications")({
  validateSearch: (search: Record<string, unknown>): { q?: string; tab?: string } => ({
    ...(typeof search['q'] === 'string' && search['q'] ? { q: search['q'] } : {}),
    ...(typeof search['tab'] === 'string' && search['tab'] ? { tab: search['tab'] } : {}),
  }),
  head: () => ({ meta: [
    { title: 'Notifications | Snapon Braces' },
    { name: 'description', content: 'Search your notifications and review project, message and billing updates.' },
    { property: 'og:title', content: 'Notifications | Snapon Braces' },
    { property: 'og:description', content: 'Search your notifications and review recent updates.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
      <Notifications />
    </ProtectedRoute>
  ),
});
