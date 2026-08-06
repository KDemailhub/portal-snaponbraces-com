import { createFileRoute } from "@tanstack/react-router";
import PatientPortalPublic from "@/pages/PatientPortalPublic";

export const Route = createFileRoute("/p/$token")({
  component: PatientPortalPublic,
});
