/**
 * critical-transitions — decides when a Kanban move requires a mandatory
 * reason. A move is "critical" when it's either:
 *   - Backward (target column index < current column index), or
 *   - Into a destination column flagged as critical for that lane
 *     (cancellations, voids, returns, no-shows, etc.)
 *
 * Critical moves MUST be paired with logStateChange() so the rationale
 * lands in the patient timeline + audit + card history chip.
 */
import type { WorkflowLane } from '@/lib/workflow-lanes';

export const CRITICAL_DESTS: Record<WorkflowLane['id'], string[]> = {
  clinical:    ['active'], // re-opening
  design:      [],
  production:  ['returned'],
  dispatch:    ['returned'],
  invoices:    ['cancelled', 'void'],
  appointments:['cancelled', 'no_show'],
};

export interface CriticalDecision {
  critical: boolean;
  backward: boolean;
  reason: 'backward' | 'destination' | null;
}

export function evaluateMove(
  lane: WorkflowLane,
  fromStatus: string,
  toStatus: string,
): CriticalDecision {
  const idxFrom = lane.columns.findIndex(c => c.id === fromStatus);
  const idxTo   = lane.columns.findIndex(c => c.id === toStatus);
  const backward = idxFrom >= 0 && idxTo >= 0 && idxTo < idxFrom;
  const destCritical = (CRITICAL_DESTS[lane.id] || []).includes(toStatus);
  if (backward)     return { critical: true, backward: true,  reason: 'backward' };
  if (destCritical) return { critical: true, backward: false, reason: 'destination' };
  return { critical: false, backward: false, reason: null };
}

export function entityKindForLane(lane: WorkflowLane): 'production_job' | 'clinical_finding' | 'invoice' | 'appointment' {
  switch (lane.table) {
    case 'production_jobs':    return 'production_job';
    case 'clinical_findings':  return 'clinical_finding';
    case 'invoices':           return 'invoice';
    case 'appointments':       return 'appointment';
    default:                   return 'production_job';
  }
}
