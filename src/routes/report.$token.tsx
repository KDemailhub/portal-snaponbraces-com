import { createFileRoute } from "@tanstack/react-router";
import ReportView from "@/pages/ReportView";

export const Route = createFileRoute("/report/$token")({
  head: () => ({ meta: [
    { title: 'Treatment Plan Report | Snapon Braces' },
    { name: 'description', content: 'Secure shared treatment plan report from Snapon Braces.' },
    { property: 'og:title', content: 'Treatment Plan Report | Snapon Braces' },
    { property: 'og:description', content: 'Secure shared treatment plan report from Snapon Braces.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: ReportView,
});
