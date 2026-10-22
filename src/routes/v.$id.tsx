import { createFileRoute } from "@tanstack/react-router";
import PublicConsentVerify from "@/pages/PublicConsentVerify";

export const Route = createFileRoute("/v/$id")({
  head: () => ({ meta: [
    { title: 'Consent Record Verification | Snapon Braces' },
    { name: 'description', content: 'Verify a stored Snapon Braces consent signature record.' },
    { property: 'og:title', content: 'Consent Record Verification | Snapon Braces' },
    { property: 'og:description', content: 'Verify a stored consent signature record.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: PublicConsentVerify,
});
