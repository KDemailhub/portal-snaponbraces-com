import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import FinanceRateCards from "@/pages/FinanceRateCards";

export const Route = createFileRoute("/_shell/finance/rate-cards")({
  head: () => ({
    meta: [
      { title: "Rate Cards & Settlement Terms | Inkd" },
      { name: "description", content: "Effective-dated consultant and clinic rate cards plus per-party settlement terms for the contribution ledger." },
      { property: "og:title", content: "Rate Cards & Settlement Terms" },
      { property: "og:description", content: "Set effective-dated shares, tax timing, cost treatment and credit rules per party and organisation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute allowedRoles={["admin", "accounts", "clinic", "lab"]}>
      <FinanceRateCards />
    </ProtectedRoute>
  ),
});
