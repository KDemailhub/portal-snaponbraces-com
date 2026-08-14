/**
 * Procedure → Invoice bridge (client entry point).
 *
 * The rules live in the DATABASE (`public.bill_procedures`), not here:
 *   - only ever appends to an OPEN DRAFT invoice for that project; sent, paid,
 *     cancelled and locked documents are untouchable. If none is open a new
 *     draft is created and the result says so.
 *   - idempotent: procedures are selected under an advisory lock with
 *     `invoice_id IS NULL`, and a trigger refuses to move an already-billed
 *     procedure onto a second invoice. A retry bills nothing.
 *   - nothing is billed automatically on procedure completion. Billing is a
 *     deliberate action taken from the unbilled register.
 *
 * Soft-delete: the register and the bridge both filter the AUTHORITATIVE
 * columns (`procedure_records.is_deleted`, `invoices.is_deleted`,
 * `patients.archived_at`) inside the SQL — see docs/soft-delete-convention.md.
 */
import { supabase } from '@/integrations/supabase/client';

export interface UnbilledProcedure {
  procedure_id: string;
  patient_id: string;
  patient_name: string;
  procedure_name: string;
  procedure_code: string | null;
  fee: number;
  completed_at: string;
  age_days: number;
  provider_id: string | null;
}

export interface BillResult {
  billed: number;
  skipped: number;
  amount_added: number;
  invoice_id: string | null;
  invoice_number: string | null;
  created_invoice: boolean;
  opened_new_because_existing_closed?: boolean;
  reason: 'ok' | 'nothing_to_bill';
}

/** Performed but unbilled. `patientId` omitted = global register. */
export async function fetchUnbilledProcedures(patientId?: string | null) {
  const { data, error } = await supabase.rpc('unbilled_procedures_register' as never, {
    _patient_id: patientId ?? null,
  } as never);
  if (error) return { rows: [] as UnbilledProcedure[], error: error.message };
  return { rows: (data ?? []) as unknown as UnbilledProcedure[] };
}

/**
 * Bill the given procedures (or every unbilled one for the project when
 * `procedureIds` is omitted). Safe to retry.
 */
export async function billProcedures(patientId: string, procedureIds?: string[]) {
  const { data, error } = await supabase.rpc('bill_procedures' as never, {
    _patient_id: patientId,
    _procedure_ids: procedureIds && procedureIds.length ? procedureIds : null,
  } as never);
  if (error) return { saved: false as const, error: error.message };
  return { saved: true as const, result: data as unknown as BillResult };
}
