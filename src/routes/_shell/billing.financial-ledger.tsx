import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_shell/billing/financial-ledger")({
  beforeLoad: () => {
    throw redirect({ to: "/finance/ledger", replace: true });
  },
});
