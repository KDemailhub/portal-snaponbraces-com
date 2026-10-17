import { createFileRoute } from "@tanstack/react-router";
import JourneyView from "@/pages/JourneyView";

export const Route = createFileRoute("/journey/$token")({
  head: () => ({ meta: [
    { title: 'Treatment Journey | Snapon Braces' },
    { name: 'description', content: 'Secure shared treatment journey from Snapon Braces.' },
    { property: 'og:title', content: 'Treatment Journey | Snapon Braces' },
    { property: 'og:description', content: 'Secure shared treatment journey from Snapon Braces.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: JourneyView,
});
