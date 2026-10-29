import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Messages from "@/pages/Messages";

export const Route = createFileRoute("/_shell/messages")({
  head: () => ({ meta: [
    { title: 'Messages | Snapon Braces' },
    { name: 'description', content: 'Project conversations and direct messages in Snapon Braces.' },
    { property: 'og:title', content: 'Messages | Snapon Braces' },
    { property: 'og:description', content: 'Project conversations and direct messages in Snapon Braces.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
      <Messages />
    </ProtectedRoute>
  ),
});
