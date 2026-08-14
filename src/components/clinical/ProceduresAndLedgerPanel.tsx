/**
 * ProceduresAndLedgerPanel — merges the old "Execution" sub-tab with the
 * reconciliation ledger into a single workflow surface.
 *
 * Contains (top → bottom):
 *   1. Procedure execution list (reuses ProcedureExecutionInline), including
 *      the ad-hoc add row so follow-up visits don't require a plan.
 *   2. Reconciliation ledger (reuses PatientNotesLedger) for free-text
 *      comments and the auto-generated audit stream.
 *
 * Billing context lives in the Billing module only — surfacing it inside
 * Clinical caused confusing RBAC + workflow overlap.
 */
import { lazy, Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import ProcedureExecutionInline from './ProcedureExecutionInline';
import UnbilledRegister from '@/components/billing/UnbilledRegister';

const PatientNotesLedger = lazy(() => import('@/components/PatientNotesLedger'));

interface Props {
  patientId: string;
  patientName?: string;
  onProcedureChange?: () => void;
  /** Bumped by parent to force ProcedureExecutionInline to re-fetch
   *  (e.g. after a treatment plan is finalised). */
  reloadSignal?: number;
}

export default function ProceduresAndLedgerPanel({ patientId, patientName, onProcedureChange, reloadSignal }: Props) {
  return (
    <div className="space-y-3">
      {/* Performed but unbilled — billing is deliberate, never automatic */}
      <UnbilledRegister patientId={patientId} onBilled={() => { onProcedureChange?.(); }} />

      {/* Execution list + ad-hoc add */}
      <div className="rounded-md border bg-card">
        <ProcedureExecutionInline
          patientId={patientId}
          patientName={patientName}
          embedded
          onBillingUpdate={() => { onProcedureChange?.(); }}
          reloadSignal={reloadSignal}
        />
      </div>

      {/* Reconciliation ledger */}
      <div className="rounded-md border bg-card p-3">
        <Suspense fallback={<Skeleton className="h-32 w-full" />}>
          <PatientNotesLedger patientId={patientId} embedded />
        </Suspense>
      </div>
    </div>
  );
}