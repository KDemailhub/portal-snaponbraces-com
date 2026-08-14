/**
 * Plan option → Estimate bridge (client entry point).
 *
 * The rules live in the DATABASE (`public.estimate_from_plan_option`), not here:
 *   - only ever appends to an OPEN DRAFT estimate bound to that plan option.
 *     A sent / approved / rejected / locked estimate is never modified — the
 *     bridge opens a fresh draft and the result says so
 *     (`opened_new_because_existing_closed`).
 *   - idempotent in three layers: an advisory lock per plan option, a
 *     COALESCE'd `plan_line_key` dedupe inside the target draft, and a partial
 *     UNIQUE index allowing at most one live draft estimate per option plus a
 *     trigger refusing to re-point a bound document at another option.
 *     A retry adds nothing and never creates a second estimate.
 *   - nothing is quoted automatically when a plan is published. Quoting is a
 *     deliberate action taken from the plan or the unquoted register, so the
 *     price is reviewed before a client sees it.
 *   - the estimate keeps the normal draft → sent → approved|rejected machine.
 *
 * Soft-delete: register and bridge both filter the AUTHORITATIVE columns
 * (`treatment_plan_options.is_deleted`, `invoices.is_deleted`,
 * `patients.archived_at`) inside the SQL — see docs/soft-delete-convention.md.
 */
import { supabase } from '@/integrations/supabase/client';

export interface UnquotedPlanOption {
  option_id: string;
  patient_id: string;
  patient_name: string;
  option_name: string;
  option_status: string;
  total_estimate: number;
  plan_id: string | null;
  plan_name: string | null;
  created_at: string;
  age_days: number;
}

export interface QuoteResult {
  added_lines: number;
  skipped_lines: number;
  estimate_id: string | null;
  estimate_number: string | null;
  created_estimate: boolean;
  total?: number;
  opened_new_because_existing_closed?: boolean;
  reason: 'ok' | 'already_quoted' | 'nothing_to_quote';
}

/** Planned but never quoted. `patientId` omitted = global register. */
export async function fetchUnquotedPlanOptions(patientId?: string | null) {
  const { data, error } = await supabase.rpc('unquoted_plan_options_register' as never, {
    _patient_id: patientId ?? null,
  } as never);
  if (error) return { rows: [] as UnquotedPlanOption[], error: error.message };
  return { rows: (data ?? []) as unknown as UnquotedPlanOption[] };
}

/**
 * Carry a plan option's pricing and line items into an estimate.
 * `mode: 'auto'` updates the open draft when there is one; `'new'` always
 * opens a fresh draft. Safe to retry either way.
 */
export async function quotePlanOption(
  optionId: string,
  opts: { mode?: 'auto' | 'new'; planId?: string | null } = {},
) {
  const { data, error } = await supabase.rpc('estimate_from_plan_option' as never, {
    _option_id: optionId,
    _mode: opts.mode ?? 'auto',
    _plan_id: opts.planId ?? null,
  } as never);
  if (error) return { saved: false as const, error: error.message };
  return { saved: true as const, result: data as unknown as QuoteResult };
}
