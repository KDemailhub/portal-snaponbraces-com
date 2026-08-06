import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import KioskCheckIn from "@/pages/KioskCheckIn";

export const Route = createFileRoute("/kiosk")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'receptionist', 'coordinator']}>
      <KioskCheckIn />
    </ProtectedRoute>
  ),
});
