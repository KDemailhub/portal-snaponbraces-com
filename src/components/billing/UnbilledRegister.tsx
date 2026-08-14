/**
 * "Performed but unbilled" register.
 *
 * Answers the question nothing in the app answered before: which completed
 * procedures have never reached an invoice, and how long have they been
 * waiting. Billing is a deliberate action taken here — procedures are never
 * auto-billed on completion, so fees can be reviewed before a patient is
 * charged.
 *
 * `patientId` given  → the register for one project (Clinical → Procedures).
 * `patientId` absent → the global register (Billing).
 *
 * The append rules (draft-only, never touch a sent/paid/locked invoice, never
 * double-bill on retry) are enforced in the database. See
 * src/services/billing-bridge.ts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useNavigate } from '@/lib/router-compat';
import { AlertCircle, FileText, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { useRole } from '@/hooks/useRole';
import { canEditInvoice } from '@/lib/billing-permissions';
import { formatBase } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import { billProcedures, fetchUnbilledProcedures, type UnbilledProcedure } from '@/services/billing-bridge';

interface Props {
  /** Omit for the global register. */
  patientId?: string | null;
  /** Called after a successful billing run so the host can refresh. */
  onBilled?: () => void;
  className?: string;
}

const ageTone = (days: number) =>
  days >= 30 ? 'bg-destructive/10 text-destructive'
  : days >= 7 ? 'bg-warning/10 text-warning'
  : 'bg-muted text-muted-foreground';

export default function UnbilledRegister({ patientId, onBilled, className }: Props) {
  const { role } = useRole();
  const navigate = useNavigate();
  const [rows, setRows] = useState<UnbilledProcedure[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { busy, stage, run } = useSubmitGuard();

  const mayBill = canEditInvoice(role);

  const load = useCallback(async () => {
    setLoading(true);
    const { rows: r, error } = await fetchUnbilledProcedures(patientId ?? null);
    if (error) toast.error(error);
    setRows(r);
    setSelected(new Set());
    setLoading(false);
  }, [patientId]);

  useEffect(() => { void load(); }, [load]);

  /** Grouped so the global register bills one project at a time. */
  const groups = useMemo(() => {
    const m = new Map<string, { patient_id: string; patient_name: string; items: UnbilledProcedure[] }>();
    for (const r of rows) {
      const g = m.get(r.patient_id) ?? { patient_id: r.patient_id, patient_name: r.patient_name, items: [] };
      g.items.push(r);
      m.set(r.patient_id, g);
    }
    return [...m.values()];
  }, [rows]);

  const total = useMemo(() => rows.reduce((s, r) => s + Number(r.fee || 0), 0), [rows]);

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const bill = (pid: string, items: UnbilledProcedure[]) => run(async (setStage) => {
    const chosen = items.filter(i => selected.size === 0 || selected.has(i.procedure_id));
    if (chosen.length === 0) { toast.info('Nothing selected for this project'); return; }
    setStage('Resolving draft invoice');
    const res = await billProcedures(pid, chosen.map(c => c.procedure_id));
    if (!res.saved) { toast.error(res.error); return; }
    const r = res.result;
    if (r.billed === 0) {
      toast.info('Already billed — nothing was added');
    } else {
      setStage('Appending lines');
      toast.success(
        `${r.billed} procedure${r.billed === 1 ? '' : 's'} → ${r.invoice_number} (${formatBase(r.amount_added)})`,
        {
          description: r.created_invoice
            ? (r.opened_new_because_existing_closed
                ? 'The existing invoice was already sent or paid, so a new draft was opened.'
                : 'A new draft invoice was created.')
            : 'Appended to the open draft invoice.',
          action: r.invoice_id
            ? { label: 'Open', onClick: () => navigate(`/billing?invoice=${r.invoice_id}`) }
            : undefined,
        },
      );
    }
    await load();
    onBilled?.();
  });

  if (loading) return <Skeleton className={`h-28 w-full ${className ?? ''}`} />;

  if (rows.length === 0) {
    return (
      <Card className={className}>
        <CardContent className="p-4 text-xs text-muted-foreground flex items-center gap-2">
          <FileText className="w-4 h-4" />
          No completed procedures are waiting to be billed.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={className}>
      <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-warning" />
          Performed but unbilled
          <Badge variant="secondary" className="text-[10px]">{rows.length}</Badge>
          <span className="text-xs font-normal text-muted-foreground">{formatBase(total)}</span>
        </CardTitle>
        <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => void load()} disabled={busy}>
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </CardHeader>
      <CardContent className="p-4 pt-0 space-y-4">
        {groups.map(g => (
          <div key={g.patient_id} className="space-y-2">
            {!patientId && (
              <p className="text-xs font-medium">{g.patient_name}</p>
            )}
            <div className="rounded-md border divide-y">
              {g.items.map(i => (
                <label key={i.procedure_id} className="flex items-center gap-3 p-2 text-xs cursor-pointer">
                  <Checkbox
                    checked={selected.size === 0 || selected.has(i.procedure_id)}
                    onCheckedChange={() => toggle(i.procedure_id)}
                    disabled={busy}
                  />
                  <span className="flex-1 truncate">
                    {i.procedure_name}
                    {i.procedure_code ? <span className="text-muted-foreground"> · {i.procedure_code}</span> : null}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] ${ageTone(i.age_days)}`}>
                    {i.age_days}d
                  </span>
                  <span className="text-muted-foreground hidden sm:inline">{formatDate(i.completed_at)}</span>
                  <span className="font-medium tabular-nums w-20 text-right">{formatBase(i.fee)}</span>
                </label>
              ))}
            </div>
            {mayBill ? (
              <SubmitButton
                size="sm"
                busy={busy}
                stage={stage}
                onClick={() => bill(g.patient_id, g.items)}
              >
                Add to draft invoice
              </SubmitButton>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                You can see what is unbilled; billing is done by accounts.
              </p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
