import { createFileRoute } from "@tanstack/react-router";
import JourneyView from "@/pages/JourneyView";

export const Route = createFileRoute("/journey/$token")({
  component: JourneyView,
});
