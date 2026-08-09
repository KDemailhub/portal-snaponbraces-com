/**
 * CreateInvoiceFromPlanButton — single canonical handoff from a treatment plan
 * (or any patient + phase context) into `/billing/new` with full prefill so the
 * invoice editor lights up the relational chips (patient · phase · plan · case).
 *
 * Mirrors the pattern of `RequestProductionFromReport`: small, gated, reusable.
 *
 * Why centralised: previously every page built its own /billing/new URL and
 * routinely forgot one of (phaseId, planId, planOptionId, procedureIds), which
 * left the invoice header chip-less. Funnel everything through here.
 */
import { useNavigate } from '@/lib/router-compat';
import { Button, type ButtonProps } from '@/components/ui/button';
import { CreditCard } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CreateInvoiceFromPlanButtonProps
  extends Omit<ButtonProps, 'onClick'> {
  patientId: string;
  patientName: string;
  phaseId?: string | null;
  /** treatment_plans.id — propagated for context chips */
  planId?: string | null;
  /** treatment_plan_options.id — used by Billing to infer the phase */
  planOptionId?: string | null;
  /** Optional pre-resolved line items in the legacy `prefill` query format. */
  prefill?: string | null;
  /** Optional comma-separated procedure_records ids to back-link on save. */
  procedureIds?: string[] | null;
  label?: string;
  hideIcon?: boolean;
}

export function buildInvoiceFromPlanUrl(p: Omit<CreateInvoiceFromPlanButtonProps, 'children' | 'label' | 'hideIcon'>) {
  const params = new URLSearchParams();
  params.set('patientId', p.patientId);
  if (p.patientName) params.set('patientName', p.patientName);
  if (p.phaseId) params.set('phaseId', p.phaseId);
  if (p.planId) params.set('planId', p.planId);
  if (p.planOptionId) params.set('planOptionId', p.planOptionId);
  if (p.prefill) params.set('prefill', p.prefill);
  if (p.procedureIds && p.procedureIds.length) params.set('procedureIds', p.procedureIds.join(','));
  return `/billing/new?${params.toString()}`;
}

export default function CreateInvoiceFromPlanButton({
  patientId, patientName, phaseId, planId, planOptionId, prefill, procedureIds,
  label = 'Create invoice', hideIcon, className, variant = 'outline', size = 'sm',
  ...rest
}: CreateInvoiceFromPlanButtonProps) {
  const navigate = useNavigate();
  return (
    <Button
      variant={variant}
      size={size}
      className={cn('text-emerald-700 border-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/20', className)}
      onClick={() => navigate(buildInvoiceFromPlanUrl({
        patientId, patientName, phaseId, planId, planOptionId, prefill, procedureIds,
      }))}
      {...rest}
    >
      {!hideIcon && <CreditCard className="w-3 h-3 mr-1" />}
      {label}
    </Button>
  );
}
