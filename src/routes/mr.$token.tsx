import { createFileRoute } from "@tanstack/react-router";
import PublicMessageReply from "@/pages/PublicMessageReply";

export const Route = createFileRoute("/mr/$token")({
  head: () => ({
    meta: [
      { title: "Reply to your message — Snapon Braces" },
      { name: "description", content: "Reply to a message from the Snapon Braces portal without signing in." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Reply to your message — Snapon Braces" },
      { property: "og:description", content: "Reply to a message from the Snapon Braces portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PublicMessageReply,
});
