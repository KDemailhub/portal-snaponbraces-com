/**
 * ProceduresAndLedgerPanel — the clinical working surface for one project.
 *
 * Everything is visible by default in one clean, structured column. A compact
 * filter bar at the top lets the clinician narrow the view to just what they
 * need — with "Check all" / "Clear all" for one-tap switching:
 *
 *   1. Procedures and their actions (add, start, complete, task, hand over)
 *   2. Completed and waiting to be billed
 *   3. Notes and voice transcripts written by people
 *   4. Procedure activity — the automatic trail of created / started / completed
 *
 * Nothing is removed: the notes and the audit trail are the same records as
 * before, only grouped into named sections instead of one long stream.
 */
import { lazy, Suspense, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Syringe, Receipt, ScrollText, History, Mic } from 'lucide-react';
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

type SectionKey = 'procedures' | 'billing' | 'notes' | 'activity';

const SECTIONS: { key: SectionKey; label: string; icon: typeof Syringe }[] = [
  { key: 'procedures', label: 'Procedures', icon: Syringe },
  { key: 'billing', label: 'Completed & waiting to be billed', icon: Receipt },
  { key: 'notes', label: 'Notes & voice transcripts', icon: ScrollText },
  { key: 'activity', label: 'Procedure activity & history', icon: History },
];

const ALL: SectionKey[] = SECTIONS.map((s) => s.key);

/** Defined at module scope on purpose: a component declared inside the parent
 *  is a new type on every render, which remounts its children endlessly. */
function Section({ k, children }: { k: SectionKey; children: React.ReactNode }) {
  const meta = SECTIONS.find((s) => s.key === k)!;
  const Icon = meta.icon;
  return (
    <section className="border rounded-lg bg-card overflow-hidden">
      <header className="flex items-center gap-1.5 px-3 py-2 border-b bg-muted/30">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        <h3 className="text-xs font-semibold tracking-tight">{meta.label}</h3>
      </header>
      <div className="p-3">{children}</div>
    </section>
  );
}

export default function ProceduresAndLedgerPanel({ patientId, patientName, onProcedureChange, reloadSignal }: Props) {
  // Everything shows by default — the clinician sees the whole picture and
  // unchecks what they don't want rather than hunting through collapsed panels.
  const [shown, setShown] = useState<SectionKey[]>(ALL);
  const isOn = (k: SectionKey) => shown.includes(k);
  const toggle = (k: SectionKey) =>
    setShown((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));


  return (
    <div className="space-y-3">
      {/* Filter bar — what to show, nothing else. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-muted/20 px-3 py-2">
        {SECTIONS.map(({ key, label }) => (
          <label key={key} className="flex items-center gap-1.5 text-[11px] cursor-pointer select-none">
            <Checkbox
              checked={isOn(key)}
              onCheckedChange={() => toggle(key)}
              aria-label={label}
              className="h-3.5 w-3.5"
            />
            <span className={isOn(key) ? 'font-medium' : 'text-muted-foreground'}>{label}</span>
          </label>
        ))}
        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[10px]"
            disabled={shown.length === ALL.length}
            onClick={() => setShown(ALL)}
          >
            Check all
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[10px]"
            disabled={shown.length === 0}
            onClick={() => setShown([])}
          >
            Clear all
          </Button>
        </div>
      </div>

      {shown.length === 0 && (
        <p className="text-[11px] text-muted-foreground px-1 py-4 text-center">
          Nothing selected — tick a section above, or use Check all.
        </p>
      )}

      {isOn('procedures') && (
        <Section k="procedures">
          <div className="-mx-3 -my-3">
            <ProcedureExecutionInline
              patientId={patientId}
              patientName={patientName}
              embedded
              onBillingUpdate={() => { onProcedureChange?.(); }}
              reloadSignal={reloadSignal}
            />
          </div>
        </Section>
      )}

      {isOn('billing') && (
        <Section k="billing">
          {/* Billing stays deliberate — completed work is never charged automatically. */}
          <UnbilledRegister patientId={patientId} onBilled={() => { onProcedureChange?.(); }} />
        </Section>
      )}

      {isOn('notes') && (
        <Section k="notes">
          {/* The voice hint belongs here, with the transcripts it relates to. */}
          <p className="mb-2 flex items-start gap-1.5 text-[10px] text-muted-foreground bg-muted/40 rounded px-2 py-1">
            <Mic className="w-3 h-3 mt-[1px] shrink-0" />
            <span>
              To update statuses by voice, use the Voice-to-Clinical recorder at the top of this page —
              say e.g. &ldquo;16 composite done&rdquo; or &ldquo;28 extracted today&rdquo;.
            </span>
          </p>
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <PatientNotesLedger patientId={patientId} embedded onlyPeopleWritten />
          </Suspense>
        </Section>
      )}

      {isOn('activity') && (
        <Section k="activity">
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <PatientNotesLedger patientId={patientId} embedded onlyAutomatic />
          </Suspense>
        </Section>
      )}
    </div>
  );
}
