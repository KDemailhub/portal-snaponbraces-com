import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ConsentForms from "@/pages/ConsentForms";

export const Route = createFileRoute("/_shell/consent-forms")({
  head: () => ({ meta: [
    { title: 'Consent Forms | Snapon Braces' },
    { name: 'description', content: 'Prepare project-specific clinic consent forms in Snapon Braces.' },
    { property: 'og:title', content: 'Consent Forms | Snapon Braces' },
    { property: 'og:description', content: 'Project-specific clinic consent preparation and records.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']} moduleAccess={{ coordinator: 'read', receptionist: 'read', doctor: 'full' }} >
      <ConsentForms />
    </ProtectedRoute>
  ),
});
