import { createFileRoute } from "@tanstack/react-router";
import PublicShop from "@/pages/PublicShop";

export const Route = createFileRoute("/shop/$token")({
  component: PublicShop,
  head: () => ({
    meta: [
      { title: "Your price list — Snap-on Braces" },
      { name: "description", content: "Browse the range, choose quantities and send your basket to receive an estimate." },
      { property: "og:title", content: "Your price list — Snap-on Braces" },
      { property: "og:description", content: "Choose the items you need and receive an estimate to approve or decline." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
