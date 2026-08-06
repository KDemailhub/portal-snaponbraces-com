import { createFileRoute } from "@tanstack/react-router";
import AdminActivate from "@/pages/AdminActivate";

export const Route = createFileRoute("/admin-activate")({
  component: AdminActivate,
});
