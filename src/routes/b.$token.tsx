import { createFileRoute } from "@tanstack/react-router";
import PublicBookV2 from "@/pages/PublicBookV2";

export const Route = createFileRoute("/b/$token")({
  component: PublicBookV2,
});
