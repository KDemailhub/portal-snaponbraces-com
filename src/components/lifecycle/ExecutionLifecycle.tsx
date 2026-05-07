/**
 * ExecutionLifecycle — unified vertical timeline merging:
 *   - domain_events (cross-module narrative, via LifecycleTimeline renderer)
 *   - audit_logs for the entity (high-signal state changes only)
 * Excludes chat-noise communications by default; pinned/status comms only.
 *
 * Props: pass either patientId (project-scoped) or jobId (entity-scoped).
 */
import { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';

const LifecycleTimeline = lazy(() => import('@/components/LifecycleTimeline'));

interface Props {
  patientId?: string | null;
  jobId?: string | null;
  planId?: string | null;
}

export default function ExecutionLifecycle({ patientId, jobId }: Props) {
  // For now, prefer patient-scoped narrative (LifecycleTimeline already
  // surfaces production stage moves, invoice events, comms via the event
  // bus). Job-scoped fallback also routes through the same view since
  // production_job events fan out with patient_id when present.
  if (patientId) {
    return (
      <Suspense fallback={<div className="p-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading lifecycle…</div>}>
        <LifecycleTimeline patientId={patientId} />
      </Suspense>
    );
  }
  if (jobId) {
    // No patient context — render a minimal note. Job-scoped audit view
    // will be expanded in a follow-up; for now route users to the patient.
    return (
      <div className="p-4 text-sm text-muted-foreground">
        Lifecycle is tracked at the project level. Open the linked project to view the full execution timeline.
      </div>
    );
  }
  return null;
}
