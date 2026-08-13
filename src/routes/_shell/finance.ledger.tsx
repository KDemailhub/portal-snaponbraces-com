import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import ContributionLedger from "@/pages/ContributionLedger";

export const Route = createFileRoute("/_shell/finance/ledger")({
  head: () => ({
    meta: [
      { title: "Contribution Ledger — Shadow Mode | Inkd" },
      { name: "description", content: "Read-only reconciliation of consultant and clinic contribution shares accrued on cleared cash, in shadow mode." },
      { property: "og:title", content: "Contribution Ledger — Shadow Mode" },
      { property: "og:description", content: "Reconcile shadow contribution shares against collected cash before anything becomes payable." },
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
