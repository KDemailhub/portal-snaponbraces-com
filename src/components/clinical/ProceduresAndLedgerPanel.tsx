/**
 * ProceduresAndLedgerPanel — the clinical working surface for one project.
 *
 * Previously everything (procedures, billing state, notes, and every automatic
 * audit entry) arrived as one long stream, so adding a few procedures buried the
 * clinician's own notes. The same information is now grouped into named sections
 * that can be collapsed:
 *
 *   1. Procedures and their actions (add, start, complete, task, hand over)
 *   2. Completed and waiting to be billed
 *   3. Notes and voice transcripts written by people
 *   4. Procedure activity — the automatic trail of created / started / completed
 *
 * Nothing is removed: the notes and the audit trail are the same records as
 * before, only presented as separate sections instead of one column.
 */
import { lazy, Suspense, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Syringe, Receipt, ScrollText, History } from 'lucide-react';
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
  // Procedures and billing are open by default — that is the chair-side job.
  // Notes and the automatic trail start collapsed so they no longer dominate.
  const [open, setOpen] = useState<string[]>(['procedures', 'billing']);

  return (
    <Accordion type="multiple" value={open} onValueChange={setOpen} className="space-y-2">
      <AccordionItem value="procedures" className="border rounded-md bg-card px-0">
        <AccordionTrigger className="px-3 py-2 text-xs font-semibold hover:no-underline">
          <span className="flex items-center gap-1.5"><Syringe className="w-3.5 h-3.5" /> Procedures</span>
        </AccordionTrigger>
        <AccordionContent className="px-0 pb-0">
          <ProcedureExecutionInline
            patientId={patientId}
            patientName={patientName}
            embedded
            onBillingUpdate={() => { onProcedureChange?.(); }}
            reloadSignal={reloadSignal}
          />
        </AccordionContent>
      </AccordionItem>

      <AccordionItem value="billing" className="border rounded-md bg-card">
        <AccordionTrigger className="px-3 py-2 text-xs font-semibold hover:no-underline">
          <span className="flex items-center gap-1.5"><Receipt className="w-3.5 h-3.5" /> Completed and waiting to be billed</span>
        </AccordionTrigger>
        <AccordionContent className="px-3 pb-3">
          {/* Billing stays deliberate — completed work is never charged automatically. */}
          <UnbilledRegister patientId={patientId} onBilled={() => { onProcedureChange?.(); }} />
        </AccordionContent>
      </AccordionItem>

      <AccordionItem value="notes" className="border rounded-md bg-card">
        <AccordionTrigger className="px-3 py-2 text-xs font-semibold hover:no-underline">
          <span className="flex items-center gap-1.5"><ScrollText className="w-3.5 h-3.5" /> Notes and voice transcripts</span>
        </AccordionTrigger>
        <AccordionContent className="px-3 pb-3">
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <PatientNotesLedger patientId={patientId} embedded onlyPeopleWritten />
          </Suspense>
        </AccordionContent>
      </AccordionItem>

      <AccordionItem value="activity" className="border rounded-md bg-card">
        <AccordionTrigger className="px-3 py-2 text-xs font-semibold hover:no-underline">
          <span className="flex items-center gap-1.5"><History className="w-3.5 h-3.5" /> Procedure activity and history</span>
        </AccordionTrigger>
        <AccordionContent className="px-3 pb-3">
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <PatientNotesLedger patientId={patientId} embedded onlyAutomatic />
          </Suspense>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
