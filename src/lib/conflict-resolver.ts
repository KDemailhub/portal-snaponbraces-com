/**
 * Conflict-Resolution Middleware (Bimodal Agentic — M1)
 * ------------------------------------------------------
 * Performs semantic checks BEFORE writes hit Supabase.
 * Returns a structured result so callers can prompt the user
 * to confirm/cancel when conflicts exist. Never throws —
 * the caller decides what to do with the conflicts.
 */
import { supabase } from '@/integrations/supabase/client';

export type Conflict = {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  refId?: string;
};

export type ConflictResult = { ok: boolean; conflicts: Conflict[] };

const ok = (): ConflictResult => ({ ok: true, conflicts: [] });
const fail = (conflicts: Conflict[]): ConflictResult => ({
  ok: conflicts.every((c) => c.severity !== 'error'),
  conflicts,
});

/** Duplicate patient by name + age (DOB not stored — using closest signal). */
export async function checkDuplicatePatient(input: {
  patient_name: string;
  patient_age?: number | null;
  contact_phone?: string | null;
}): Promise<ConflictResult> {
  const conflicts: Conflict[] = [];
  if (!input.patient_name?.trim()) return ok();

  const { data } = await supabase
    .from('patients')
    .select('id, patient_name, patient_age, contact_phone')
    .ilike('patient_name', input.patient_name.trim())
    .limit(5);

  for (const p of data ?? []) {
    const ageMatch =
      input.patient_age != null && p.patient_age != null && p.patient_age === input.patient_age;
    const phoneMatch =
      !!input.contact_phone && !!p.contact_phone && p.contact_phone === input.contact_phone;
    if (ageMatch || phoneMatch) {
      conflicts.push({
        code: 'duplicate_patient',
        severity: 'warning',
        message: `Possible duplicate of existing patient "${p.patient_name}".`,
        refId: p.id,
      });
    }
  }
  return fail(conflicts);
}

/** Overlapping appointment slot for a provider on a given date. */
export async function checkAppointmentOverlap(input: {
  provider_id: string;
  appointment_date: string; // YYYY-MM-DD
  start_time: string; // HH:mm
  duration_minutes?: number;
  excludeId?: string;
}): Promise<ConflictResult> {
  if (!input.provider_id || !input.appointment_date || !input.start_time) return ok();

  const { data } = await supabase
    .from('appointments')
    .select('id, start_time, end_time, duration_minutes, status')
    .eq('provider_id', input.provider_id)
    .eq('appointment_date', input.appointment_date)
    .neq('status', 'cancelled')
    .neq('status', 'rejected')
    .eq('is_deleted', false);

  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const startNew = toMin(input.start_time);
  const endNew = startNew + (input.duration_minutes ?? 30);

  const conflicts: Conflict[] = [];
  for (const a of data ?? []) {
    if (input.excludeId && a.id === input.excludeId) continue;
    const startEx = toMin(a.start_time);
    const endEx = a.end_time ? toMin(a.end_time) : startEx + (a.duration_minutes ?? 30);
    if (startNew < endEx && endNew > startEx) {
      conflicts.push({
        code: 'appointment_overlap',
        severity: 'error',
        message: `Provider already booked from ${a.start_time} for ${a.duration_minutes ?? 30}min.`,
        refId: a.id,
      });
    }
  }
  return fail(conflicts);
}

/** Avoid creating a second non-cancelled invoice for the same plan/phase. */
export async function checkDuplicateInvoiceForPlan(input: {
  phase_id?: string | null;
  case_request_id?: string | null;
}): Promise<ConflictResult> {
  if (!input.phase_id && !input.case_request_id) return ok();
  const conflicts: Conflict[] = [];

  if (input.phase_id) {
    const { data } = await supabase
      .from('invoices')
      .select('id, invoice_number, status')
      .eq('phase_id', input.phase_id)
      .eq('is_deleted', false)
      .neq('status', 'cancelled');
    for (const inv of data ?? []) {
      conflicts.push({
        code: 'duplicate_invoice_phase',
        severity: 'warning',
        message: `An invoice ${inv.invoice_number ?? inv.id} already exists for this phase.`,
        refId: inv.id,
      });
    }
  }
  return fail(conflicts);
}

/** Duplicate finding for the same patient + tooth + ICD code. */
export async function checkDuplicateFinding(input: {
  patient_id: string;
  tooth_numbers?: string[];
  icd10_codes?: Array<{ code: string }> | null;
}): Promise<ConflictResult> {
  if (!input.patient_id || !input.tooth_numbers?.length) return ok();
  const codes = (input.icd10_codes ?? []).map((c) => c?.code).filter(Boolean);

  const { data } = await supabase
    .from('clinical_findings')
    .select('id, tooth_numbers, icd10_codes, status')
    .eq('patient_id', input.patient_id)
    .eq('is_deleted', false)
    .neq('status', 'resolved');

  const conflicts: Conflict[] = [];
  for (const f of data ?? []) {
    const overlapTooth = (f.tooth_numbers ?? []).some((t: string) =>
      input.tooth_numbers!.includes(t)
    );
    const fCodes = ((f.icd10_codes as Array<{ code: string }> | null) ?? [])
      .map((c) => c?.code)
      .filter(Boolean);
    const overlapCode = codes.length === 0 || codes.some((c) => fCodes.includes(c));
    if (overlapTooth && overlapCode) {
      conflicts.push({
        code: 'duplicate_finding',
        severity: 'warning',
        message: 'Active finding already exists for this tooth/diagnosis.',
        refId: f.id,
      });
    }
  }
  return fail(conflicts);
}

/** Convenience: short human-readable summary for toast/dialog use. */
export function summarizeConflicts(result: ConflictResult): string {
  if (result.conflicts.length === 0) return 'No conflicts detected.';
  return result.conflicts.map((c) => `• ${c.message}`).join('\n');
}
