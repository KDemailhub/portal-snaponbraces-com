import { createFileRoute } from "@tanstack/react-router";
import EmailUnsubscribe from "@/pages/EmailUnsubscribe";

export const Route = createFileRoute("/email-unsubscribe")({
  component: EmailUnsubscribe,
});
