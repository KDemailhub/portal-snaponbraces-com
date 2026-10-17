import { createFileRoute } from "@tanstack/react-router";
import JourneyView from "@/pages/JourneyView";

export const Route = createFileRoute("/phase/$token")({
  head: () => ({ meta: [
    { title: 'Treatment Phase | Snapon Braces' },
    { name: 'description', content: 'Secure shared treatment phase from Snapon Braces.' },
    { property: 'og:title', content: 'Treatment Phase | Snapon Braces' },
    { property: 'og:description', content: 'Secure shared treatment phase from Snapon Braces.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: () => <JourneyView shareType="phase" />,
});
