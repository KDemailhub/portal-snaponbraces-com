import { createFileRoute } from "@tanstack/react-router";
import PublicMessageReply from "@/pages/PublicMessageReply";

export const Route = createFileRoute("/mr/$token")({
  head: () => ({
    meta: [
      { title: "Reply to your message — Inkd" },
      { name: "description", content: "Reply to a message from the Inkd dental practice portal without signing in." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Reply to your message — Inkd" },
      { property: "og:description", content: "Reply to a message from the Inkd dental practice portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PublicMessageReply,
});
