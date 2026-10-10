import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ClinicalNotesIndex from "@/pages/ClinicalNotesIndex";

export const Route = createFileRoute("/_shell/clinical-notes/")({
  head: () => ({ meta: [
    { title: 'Clinical Notes | Snapon Braces' },
    { name: 'description', content: 'Clinical notes for projects accessible in your Snapon Braces workspace.' },
    { property: 'og:title', content: 'Clinical Notes | Snapon Braces' },
    { property: 'og:description', content: 'Project clinical notes in your Snapon Braces workspace.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} requirePermission={{ module: 'clinical', action: 'view' }}>
      <ClinicalNotesIndex />
    </ProtectedRoute>
  ),
});
