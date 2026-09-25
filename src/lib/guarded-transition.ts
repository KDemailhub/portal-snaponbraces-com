/**
 * guardedTransition — the ONE choke point for every status transition.
 *
 * Two defects it closes at once:
 *
 *  1. DUPLICATE EVENTS. `update({status}).eq('id', id)` succeeds even when the
 *     row is already in the target state, so a doubled click re-fires the audit
 *     log, the domain event and the notification fan-out. Adding the source
 *     state to the WHERE clause makes the second attempt match zero rows.
 *
 *  2. LOST UPDATE. A stale Kanban card (or a tab left open) currently clobbers
 *     a status another user set in between — silently, with no trace. With the
 *     source state asserted, the write is refused instead, and the caller can
 *     tell the user to refresh.
 *
 * Contract: `ok === false` means DO NOT log, DO NOT emit, DO NOT notify.
 */
import { supabase } from '@/integrations/supabase/client';

export const STALE_TRANSITION_MESSAGE =
  'This was changed by someone else — refresh to see the latest before trying again.';

export type TransitionTable =
  | 'treatment_plans'
  | 'case_requests'
  | 'production_jobs'
  | 'appointments'
  | 'aligner_treatments'
  | 'procedure_records';

export interface TransitionResult {
  ok: boolean;
  /** True when the row no longer holds the expected source state (or is gone). */
  stale: boolean;
  error?: string;
  message?: string;
}

export interface TransitionInput {
  table: TransitionTable;
  id: string;
  /** The state the caller believes the row is in right now. */
  from: string | null | undefined;
  /** The state to move to. */
  to: string;
  /** Column holding the state. `production_jobs` stage moves use `current_stage`. */
  column?: string;
  /** Extra columns written in the same guarded statement. */
  patch?: Record<string, unknown>;
}

export async function guardedTransition({
  table, id, from, to, column = 'status', patch = {},
}: TransitionInput): Promise<TransitionResult> {
  if (from === to) {
    return { ok: false, stale: true, message: 'Already in that state — nothing to change.' };
  }
  let q = supabase
    .from(table)
    .update({ [column]: to, updated_at: new Date().toISOString(), ...patch } as never)
    .eq('id', id);
  q = from === null || from === undefined ? q.is(column, null) : q.eq(column, from);

  const { data, error } = await q.select('id').limit(1);
  if (error) return { ok: false, stale: false, error: error.message, message: error.message };
  if (!data || data.length === 0) {
    return { ok: false, stale: true, message: STALE_TRANSITION_MESSAGE };
  }
  return { ok: true, stale: false };
}
