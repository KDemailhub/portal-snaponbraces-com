/**
 * Clinical Service (Bimodal Agentic — M1)
 * Thin wrapper around clinical Supabase calls that runs conflict
 * checks before writes. Existing components keep using `supabase`
 * directly; new code (and gradual migrations) should call these
 * helpers so audit + conflict resolution are uniform.
 */
import { supabase } from '@/integrations/supabase/client';
import {
  checkDuplicateFinding,
  checkAppointmentOverlap,
  type ConflictResult,
} from '@/lib/conflict-resolver';

export async function preflightFinding(input: {
  patient_id: string;
  tooth_numbers?: string[];
  icd10_codes?: Array<{ code: string }> | null;
}): Promise<ConflictResult> {
  return checkDuplicateFinding(input);
}

export async function preflightAppointment(input: {
  provider_id: string;
  appointment_date: string;
  start_time: string;
  duration_minutes?: number;
  excludeId?: string;
}): Promise<ConflictResult> {
  return checkAppointmentOverlap(input);
}

/**
 * Save a clinical finding with conflict pre-check.
 * `force=true` skips warnings (errors still block).
 */
export async function saveFinding(
  payload: Record<string, unknown>,
  opts: { force?: boolean } = {}
) {
  const result = await preflightFinding({
    patient_id: payload.patient_id as string,
    tooth_numbers: payload.tooth_numbers as string[] | undefined,
    icd10_codes: payload.icd10_codes as Array<{ code: string }> | null,
  });

  const blocking = result.conflicts.some((c) => c.severity === 'error');
  if (blocking || (!opts.force && result.conflicts.length > 0)) {
    return { saved: false as const, conflicts: result.conflicts };
  }

  const { data, error } = await supabase
    .from('clinical_findings')
    .insert(payload as never)
    .select()
    .single();

  if (error) return { saved: false as const, error: error.message, conflicts: [] };
  return { saved: true as const, data, conflicts: [] };
}
