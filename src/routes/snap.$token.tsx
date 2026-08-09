import { createFileRoute } from "@tanstack/react-router";
import SnapCapture from "@/pages/SnapCapture";

export const Route = createFileRoute("/snap/$token")({
  component: SnapCapture,
});
