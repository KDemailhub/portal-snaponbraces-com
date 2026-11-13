import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ContributionLedger from "@/pages/ContributionLedger";

export const Route = createFileRoute("/_shell/finance/ledger")({
  head: () => ({
    meta: [
      { title: "Earnings & Shares — Preview | Snapon Braces" },
      { name: "description", content: "See the doctor and clinic shares earned from payments received. Preview only." },
      { property: "og:title", content: "Earnings & Shares — Preview" },
      { property: "og:description", content: "Check doctor and clinic shares against payments received before anything is paid out." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute allowedRoles={["admin", "accounts"]} moduleAccess={{ accounts: "full" }}>
      <ContributionLedger />
    </ProtectedRoute>
  ),
});
