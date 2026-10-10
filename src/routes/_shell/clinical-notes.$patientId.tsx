import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ClinicalNotes from "@/pages/ClinicalNotes";
import { InvalidLinkGuard } from "@/components/InvalidLinkGuard";

export const Route = createFileRoute("/_shell/clinical-notes/$patientId")({
  head: () => ({ meta: [
    { title: 'Project Clinical Notes | Snapon Braces' },
    { name: 'description', content: 'Project clinical history and findings in your Snapon Braces workspace.' },
    { property: 'og:title', content: 'Project Clinical Notes | Snapon Braces' },
    { property: 'og:description', content: 'Clinical history and findings for an accessible project.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: ClinicalNotesRoute,
});

function ClinicalNotesRoute() {
  const { patientId } = Route.useParams();
  return (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} moduleAccess={{ coordinator: 'read', doctor: 'full' }} >
      <InvalidLinkGuard id={patientId} backTo="/clinical-notes" backLabel="Back to clinical">
        <ClinicalNotes />
      </InvalidLinkGuard>
    </ProtectedRoute>
  );
}
