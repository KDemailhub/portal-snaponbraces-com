/**
 * Billing Service (Bimodal Agentic — M1)
 * Wraps invoice creation with duplicate-per-plan checks.
 */
import { supabase } from '@/integrations/supabase/client';
import { checkDuplicateInvoiceForPlan, type ConflictResult } from '@/lib/conflict-resolver';

export async function preflightInvoice(input: {
  phase_id?: string | null;
  case_request_id?: string | null;
}): Promise<ConflictResult> {
  return checkDuplicateInvoiceForPlan(input);
}

export async function createInvoice(
  payload: Record<string, unknown>,
  opts: { force?: boolean } = {}
) {
  const result = await preflightInvoice({
    phase_id: (payload.phase_id as string | null) ?? null,
    case_request_id: (payload.case_request_id as string | null) ?? null,
  });

  if (!opts.force && result.conflicts.length > 0) {
    return { saved: false as const, conflicts: result.conflicts };
  }

  const { data, error } = await supabase
    .from('invoices')
    .insert(payload as never)
    .select()
    .single();

  if (error) return { saved: false as const, error: error.message, conflicts: [] };
  return { saved: true as const, data, conflicts: [] };
}
