import { createFileRoute } from "@tanstack/react-router";
import AlignerConfirm from "@/pages/AlignerConfirm";

export const Route = createFileRoute("/aligner-confirm")({
  component: AlignerConfirm,
});
