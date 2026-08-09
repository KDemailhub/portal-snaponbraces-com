import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppointmentCalendar from "@/pages/AppointmentCalendar";

export const Route = createFileRoute("/_shell/appointments")({
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']} moduleAccess={{ coordinator: 'full', receptionist: 'full', doctor: 'domain' }} >
      <AppointmentCalendar />
    </ProtectedRoute>
  ),
});
