import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import PatientDetail from "@/pages/PatientDetail";

export const Route = createFileRoute("/_shell/patient/$id")({
  validateSearch: (search: Record<string, unknown>): { tab?: string; phase?: string; plan?: string; planTab?: string } => ({
    ...(typeof search['tab'] === 'string' ? { tab: search['tab'] } : {}),
    ...(typeof search['phase'] === 'string' ? { phase: search['phase'] } : {}),
    ...(typeof search['plan'] === 'string' ? { plan: search['plan'] } : {}),
    ...(typeof search['planTab'] === 'string' ? { planTab: search['planTab'] } : {}),
  }),
  head: () => ({ meta: [
    { title: 'Project details | Snapon Braces' },
    { name: 'description', content: 'Project treatment phases, plans, files and communication.' },
    { property: 'og:title', content: 'Project details | Snapon Braces' },
    { property: 'og:description', content: 'Project treatment phases, plans, files and communication.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
      <PatientDetail />
    </ProtectedRoute>
  ),
});
