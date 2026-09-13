import { createFileRoute } from '@tanstack/react-router';
import ProtectedRoute from '@/components/ProtectedRoute';
import PersonAccess from '@/pages/PersonAccess';

export const Route = createFileRoute('/_shell/people/$userId')({
  head: () => ({
    meta: [
      { title: 'Person access · Workspace Setup' },
      { name: 'description', content: 'Review one person’s project visibility, roles, permissions, records and Circles.' },
      { property: 'og:title', content: 'Person access · Workspace Setup' },
      { property: 'og:description', content: 'Review one person’s effective access and setup.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: () => <ProtectedRoute><PersonAccess /></ProtectedRoute>,
});