import { createFileRoute, useLocation } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import CaseSubmission from "@/pages/CaseSubmission";

export const Route = createFileRoute("/_shell/case-submission/")({
  component: CaseSubmissionIndex,
});

function CaseSubmissionIndex() {
  // Key by the full search string: navigating from a project-pinned request
  // (/case-submission?project=<id>) to a fresh one (/case-submission) must
  // remount the form so no linked-project state survives.
  const location = useLocation();
  return (
    <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
      <CaseSubmission key={location.searchStr ?? ""} />
    </ProtectedRoute>
  );
}
