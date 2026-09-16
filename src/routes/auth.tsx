import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import Auth from "@/pages/Auth";
import { bootstrapRootAdmin } from "@/lib/bootstrap-root-admin.functions";

const BOOT_KEY = "inkd.root_admin_bootstrap.v1";

function AuthRoute() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sessionStorage.getItem(BOOT_KEY)) return;
    sessionStorage.setItem(BOOT_KEY, "1");
    bootstrapRootAdmin().catch(() => {
      /* first-run only; never block sign-in */
    });
  }, []);

  return <Auth />;
}

export const Route = createFileRoute("/auth")({
  component: AuthRoute,
});
