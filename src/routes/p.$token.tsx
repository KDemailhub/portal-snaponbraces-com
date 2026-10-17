import { createFileRoute } from "@tanstack/react-router";
import PatientPortalPublic from "@/pages/PatientPortalPublic";

export const Route = createFileRoute("/p/$token")({
  head: () => ({ meta: [
    { title: 'Patient companion | Snapon Braces' },
    { name: 'description', content: 'Private patient companion access for appointments, treatment updates and shared records.' },
    { property: 'og:title', content: 'Patient companion | Snapon Braces' },
    { property: 'og:description', content: 'Private appointments, treatment updates and shared records.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: PatientPortalPublic,
});
