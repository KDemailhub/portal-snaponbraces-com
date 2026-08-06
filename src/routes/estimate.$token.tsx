import { createFileRoute } from "@tanstack/react-router";
import PublicEstimate from "@/pages/PublicEstimate";

export const Route = createFileRoute("/estimate/$token")({
  component: PublicEstimate,
});
