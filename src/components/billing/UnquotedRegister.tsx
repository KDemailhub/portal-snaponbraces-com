/**
 * "Planned but never quoted" register — the mirror of UnbilledRegister.
 *
 * Same silent-leak shape as unbilled work: a plan is published, an option is
 * selected, and nobody ever sent the client a price. Nothing in the app
 * surfaced that before this register.
 *
 * `patientId` given  → the register for one project (Clinical → Plan options).
 * `patientId` absent → the global register (Billing → Estimates).
 *
 * Quoting rules (draft-only, never touch a sent/approved estimate, never
 * duplicate on retry) are enforced in the database.
 * See src/services/estimate-bridge.ts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useNavigate } from '@/lib/router-compat';
import { AlertCircle, ClipboardList, FilePlus2, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { useRole } from '@/hooks/useRole';
import { canEditInvoice } from '@/lib/billing-permissions';
import { formatBase } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import {
  fetchUnquotedPlanOptions,
  quotePlanOption,
  type QuoteResult,
  type UnquotedPlanOption,
} from '@/services/estimate-bridge';

interface Props {
  /** Omit for the global register. */
  patientId?: string | null;
  /** Called after a successful quoting run so the host can refresh. */
  onQuoted?: () => void;
  className?: string;
}

const ageTone = (days: number) =>
  days >= 30 ? 'bg-destructive/10 text-destructive'
  : days >= 7 ? 'bg-warning/10 text-warning'
  : 'bg-muted text-muted-foreground';

export default function UnquotedRegister({ patientId, onQuoted, className }: Props) {
  const { role } = useRole();
  const navigate = useNavigate();
  const [rows, setRows] = useState<UnquotedPlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const { busy, stage, run } = useSubmitGuard();

  const mayQuote = canEditInvoice(role);

  const load = useCallback(async () => {
    setLoading(true);
    const { rows: r, error } = await fetchUnquotedPlanOptions(patientId ?? null);
    if (error) toast.error(error);
    setRows(r);
    setLoading(false);
  }, [patientId]);

  useEffect(() => { void load(); }, [load]);

  const total = useMemo(
    () => rows.reduce((s, r) => s + Number(r.total_estimate || 0), 0),
    [rows],
  );

  const report = (r: QuoteResult) => {
    if (r.added_lines === 0) {
      toast.info(
        r.reason === 'already_quoted'
          ? 'Already quoted — nothing was added.'
          : 'This plan option has no priced lines to quote.',
      );
      return;
    }
    toast.success(
      `${r.added_lines} line${r.added_lines === 1 ? '' : 's'} → ${r.estimate_number}` +
        (r.total != null ? ` (${formatBase(r.total)})` : ''),
      {
        description: r.created_estimate
          ? (r.opened_new_because_existing_closed
              ? 'The existing estimate was already sent or decided, so a new draft was opened.'
              : 'A new draft estimate was created.')
          : 'Appended to the open draft estimate.',
        action: r.estimate_id
          ? { label: 'Open', onClick: () => navigate(`/billing/estimates?id=${r.estimate_id}`) }
          : undefined,
      },
    );
  };

  const quote = (row: UnquotedPlanOption, mode: 'auto' | 'new') => run(async (setStage) => {
    setStage(mode === 'new' ? 'Opening a new draft estimate' : 'Resolving draft estimate');
    const res = await quotePlanOption(row.option_id, { mode, planId: row.plan_id });
    if (!res.saved) { toast.error(res.error); return; }
    setStage('Carrying plan lines across');
    report(res.result);
    await load();
    onQuoted?.();
  });

  if (loading) return <Skeleton className={`h-28 w-full ${className ?? ''}`} />;

  if (rows.length === 0) {
    return (
      <Card className={className}>
        <CardContent className="p-4 text-xs text-muted-foreground flex items-center gap-2">
          <ClipboardList className="w-4 h-4" />
          Every selected plan option has an estimate.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={className}>
      <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-warning" />
          Planned but never quoted
          <Badge variant="secondary" className="text-[10px]">{rows.length}</Badge>
          <span className="text-xs font-normal text-muted-foreground">{formatBase(total)}</span>
        </CardTitle>
        <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => void load()} disabled={busy}>
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </CardHeader>
      <CardContent className="p-4 pt-0 space-y-3">
        {rows.map(r => (
          <div key={r.option_id} className="rounded-md border p-2 space-y-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="flex-1 truncate">
                {!patientId && <span className="font-medium">{r.patient_name} · </span>}
                {r.option_name}
                {r.plan_name ? <span className="text-muted-foreground"> · {r.plan_name}</span> : null}
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[10px] ${ageTone(r.age_days)}`}>
                {r.age_days}d
              </span>
              <span className="text-muted-foreground hidden sm:inline">{formatDate(r.created_at)}</span>
              <span className="font-medium tabular-nums w-24 text-right">{formatBase(r.total_estimate)}</span>
            </div>
            {mayQuote ? (
              <div className="flex items-center gap-2">
                <SubmitButton size="sm" busy={busy} stage={stage} onClick={() => quote(r, 'auto')}>
                  Create estimate
                </SubmitButton>
                <SubmitButton
                  size="sm"
                  variant="outline"
                  busy={busy}
                  stage={stage}
                  onClick={() => quote(r, 'new')}
                >
                  <FilePlus2 className="w-3.5 h-3.5 mr-1" />
                  New draft
                </SubmitButton>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                You can see what is unquoted; estimates are raised by accounts.
              </p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
