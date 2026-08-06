import { createFileRoute } from "@tanstack/react-router";
import ReportView from "@/pages/ReportView";

export const Route = createFileRoute("/report/$token")({
  component: ReportView,
});
