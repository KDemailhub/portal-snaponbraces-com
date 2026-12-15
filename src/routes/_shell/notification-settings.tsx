import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import NotificationSettings from "@/pages/NotificationSettings";

export const Route = createFileRoute("/_shell/notification-settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: string; emailPage?: number } => ({
    ...(search['tab'] === 'undelivered' ? { tab: 'undelivered' } : {}),
    ...(Number.isFinite(Number(search['emailPage'])) ? { emailPage: Math.max(0, Math.floor(Number(search['emailPage']))) } : {}),
  }),
  head: () => ({ meta: [
    { title: 'Notification emails | Snapon Braces' },
    { name: 'description', content: 'Review notification email failures and manage email and alert templates.' },
    { property: 'og:title', content: 'Notification emails | Snapon Braces' },
    { property: 'og:description', content: 'Administrator email recovery and alert settings.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute requireAdmin>
      <NotificationSettings />
    </ProtectedRoute>
  ),
});
