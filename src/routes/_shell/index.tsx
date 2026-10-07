import { createFileRoute } from "@tanstack/react-router";
import Index from "@/pages/Index";

export const Route = createFileRoute("/_shell/")({
  head: () => ({ meta: [
    { title: 'Workspace | Snapon Braces' },
    { name: 'description', content: 'Your Snapon Braces workspace for projects, clinical care and lab collaboration.' },
    { property: 'og:title', content: 'Workspace | Snapon Braces' },
    { property: 'og:description', content: 'Projects, clinical care and lab collaboration.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: Index,
});
