import { createFileRoute } from "@tanstack/react-router";
import PublicConsentVerify from "@/pages/PublicConsentVerify";

export const Route = createFileRoute("/v/$id")({
  component: PublicConsentVerify,
});
