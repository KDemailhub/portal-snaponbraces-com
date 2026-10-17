import { createFileRoute } from "@tanstack/react-router";
import PublicBookV2 from "@/pages/PublicBookV2";

export const Route = createFileRoute("/b/$token")({
  head: () => ({ meta: [
    { title: 'Appointment booking | Snapon Braces' },
    { name: 'description', content: 'Private appointment booking with your care provider.' },
    { property: 'og:title', content: 'Appointment booking | Snapon Braces' },
    { property: 'og:description', content: 'Private appointment booking with your care provider.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: PublicBookV2,
});
