/**
 * consent-placeholders — single source of truth for the placeholders
 * available inside consent templates. Used by:
 *   - PlaceholderPicker (insert into editor)
 *   - ConsentGenerateDialog (resolve to real values at render time)
 */
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';

export interface PlaceholderDef {
  key: string;            // {{key}}
  label: string;
  group: 'Patient' | 'Provider' | 'Clinic' | 'Treatment' | 'System';
  description?: string;
}

export const CONSENT_PLACEHOLDERS: PlaceholderDef[] = [
  // Patient
  { key: 'patient_name',  label: 'Patient name',  group: 'Patient' },
  { key: 'patient_age',   label: 'Patient age',   group: 'Patient' },
  { key: 'patient_sex',   label: 'Patient sex',   group: 'Patient' },
  { key: 'patient_id',    label: 'Project ID',    group: 'Patient' },
  { key: 'phone',         label: 'Phone',         group: 'Patient' },
  { key: 'email',         label: 'Email',         group: 'Patient' },
  { key: 'guardian_signature_block', label: 'Parent / guardian signing space', group: 'Patient', description: 'Name, relationship, signature and date lines — filled in only when the patient is under 18' },
  // Provider
  { key: 'doctor_name',   label: 'Doctor name',   group: 'Provider' },
  // Clinic / Org
  { key: 'clinic_name',   label: 'Clinic name',   group: 'Clinic' },
  { key: 'clinic_phone',  label: 'Clinic phone',  group: 'Clinic' },
  { key: 'clinic_address',label: 'Clinic address',group: 'Clinic' },
  { key: 'lab_name',      label: 'Lab name',      group: 'Clinic' },
  // Treatment context
  { key: 'plan_name',     label: 'Plan name',     group: 'Treatment' },
  { key: 'treatment_plan',label: 'Treatment plan summary', group: 'Treatment' },
  { key: 'procedure_name',label: 'Procedure(s)',  group: 'Treatment' },
  { key: 'procedures',    label: 'Procedure list',group: 'Treatment' },
  { key: 'tooth_numbers', label: 'Tooth numbers', group: 'Treatment' },
  { key: 'finding_keywords', label: 'Findings (text)', group: 'Treatment' },
  { key: 'icd10_codes',   label: 'ICD-10 codes',  group: 'Treatment' },
  { key: 'invoice_number',label: 'Invoice number',group: 'Treatment' },
  // System
  { key: 'date',          label: 'Today (date)',  group: 'System' },
  { key: 'today_date',    label: 'Today (date)',  group: 'System' },
  { key: 'today_time',    label: 'Now (time)',    group: 'System' },
  { key: 'printed_by',    label: 'Printed by',    group: 'System' },
  { key: 'printed_at',    label: 'Printed at',    group: 'System' },
];

export interface ResolvedContext {
  values: Record<string, string>;
}

/** Resolve a context for a patient by reading live clinical/billing rows. */
export async function resolveConsentContext(opts: {
  patientId: string;
  patient?: { patient_name?: string | null; doctor_name?: string | null; patient_age?: number | string | null; patient_sex?: string | null };
  treatmentOptionId?: string | null;
  invoiceNumber?: string | null;
  printedByName?: string | null;
}): Promise<ResolvedContext> {
  const { patientId } = opts;
  // Partial picker rows cannot establish clinical identity; always read typed links.
  const { data: patient, error: patientError } = await supabase.from('patients')
    .select('patient_name, patient_age, patient_sex, clinic_id, doctor_id, lab_id, contact_phone, contact_email')
    .eq('id', patientId).is('archived_at', null).single();
  if (patientError) throw patientError;
  if (!patient) throw new Error('The selected project could not be read.');
  const entityIds = [patient.clinic_id, patient.doctor_id, patient.lab_id].filter((id): id is string => Boolean(id));
  const [findingsRes, proceduresRes, planRes, entitiesRes] = await Promise.all([
    supabase.from('clinical_findings')
      .select('tooth_numbers, finding_description, icd10_codes')
      .eq('patient_id', patientId).eq('is_deleted', false)
      .order('created_at', { ascending: false }),
    supabase.from('procedure_records')
      .select('tooth_numbers, procedure_name, procedure_code')
      .eq('patient_id', patientId).eq('is_deleted', false)
      .order('created_at', { ascending: false }),
    opts.treatmentOptionId
      ? supabase.from('treatment_plan_options').select('option_name, procedures').eq('id', opts.treatmentOptionId).eq('patient_id', patientId).maybeSingle()
      : supabase.from('treatment_plans').select('plan_name, notes, phases!inner(patient_id)').eq('phases.patient_id', patientId).eq('phases.is_deleted', false).eq('is_deleted', false).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    entityIds.length
      ? supabase.from('settings_entities').select('id, entity_name, entity_type, phone, address, is_deleted').in('id', entityIds).eq('is_deleted', false).limit(3)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const findings = findingsRes.data || [];
  const procedures = proceduresRes.data || [];
  const plan: any = planRes?.data || {};
  for (const result of [findingsRes, proceduresRes, planRes, entitiesRes]) {
    if (result.error) throw result.error;
  }
  const clinic = entitiesRes.data?.find(e => e.id === patient.clinic_id && e.entity_type === 'clinic');
  const doctor = entitiesRes.data?.find(e => e.id === patient.doctor_id && e.entity_type === 'doctor');
  const lab = entitiesRes.data?.find(e => e.id === patient.lab_id && e.entity_type === 'lab');

  const allTeeth = Array.from(new Set([
    ...findings.flatMap((f: any) => (f.tooth_numbers || []) as string[]),
    ...procedures.flatMap((p: any) => (p.tooth_numbers || []) as string[]),
  ])).sort();

  const findingKeywords = findings
    .map((f: any) => {
      const teeth = (f.tooth_numbers || []).join(', ');
      return `${f.finding_description || '—'}${teeth ? ` (teeth ${teeth})` : ''}`;
    }).join('; ') || '—';

  const icd10 = Array.from(new Set(
    findings.flatMap((f: any) => Array.isArray(f.icd10_codes)
      ? (f.icd10_codes as any[]).map((c) => typeof c === 'string' ? c : c?.code).filter(Boolean)
      : [])
  )).join(', ') || '—';

  const procedureList = procedures
    .map((p: any) => {
      const teeth = (p.tooth_numbers || []).join(', ');
      return `${p.procedure_name || p.procedure_code || '—'}${teeth ? ` (teeth ${teeth})` : ''}`;
    }).join('; ') || '—';

  let treatmentPlan = '—';
  let planName = '';
  if (opts.treatmentOptionId) {
    planName = plan.option_name || '';
    const procs = (plan.procedures as any[]) || [];
    treatmentPlan = procs.map((p: any) => p.procedure_name).filter(Boolean).join('; ') || planName || '—';
  } else if (plan?.plan_name) {
    planName = plan.plan_name;
    treatmentPlan = `${plan.plan_name}${plan.notes ? ` — ${plan.notes}` : ''}`;
  }

  const now = new Date();
  const dateStr = format(now, 'dd/MM/yyyy');
  const timeStr = format(now, 'HH:mm');

  const values: Record<string, string> = {
    patient_name: patient?.patient_name || '',
    patient_age: patient?.patient_age != null ? String(patient.patient_age) : '',
    patient_sex: patient?.patient_sex || '',
    patient_id: patientId,
    phone: patient.contact_phone || '',
    email: patient.contact_email || '',
    doctor_name: doctor?.entity_name || '',
    clinic_name: clinic?.entity_name || '',
    clinic_phone: clinic?.phone || '',
    clinic_address: clinic?.address || '',
    lab_name: lab?.entity_name || '',
    plan_name: planName,
    treatment_plan: treatmentPlan,
    procedure_name: procedureList,
    procedures: procedureList,
    tooth_numbers: allTeeth.length ? allTeeth.join(', ') : '—',
    finding_keywords: findingKeywords,
    icd10_codes: icd10,
    invoice_number: opts.invoiceNumber || '',
    date: dateStr,
    today_date: dateStr,
    today_time: timeStr,
    printed_by: opts.printedByName || '',
    printed_at: `${dateStr} ${timeStr}`,
    guardian_signature_block: guardianSignatureBlock(patient?.patient_age),
  };

  return { values };
}

/** Printable blank lines for a parent / guardian to sign on paper. */
export function guardianSignatureBlock(patientAge: number | string | null | undefined, force = false): string {
  const age = patientAge == null || patientAge === '' ? null : Number(patientAge);
  if (!force && !(age != null && Number.isFinite(age) && age < 18)) return '';
  return '<div class="guardian-block" style="margin-top:28px;border-top:1px solid #ccc;padding-top:12px">'
    + '<p><strong>Parent / guardian consent (patient is under 18)</strong></p>'
    + '<p>Name of parent / guardian: ______________________________</p>'
    + '<p>Relationship to patient: ______________________ Phone: ____________________</p>'
    + '<p>Signature: ______________________________ Date: ____ / ____ / ________</p>'
    + '</div>';
}

/** Replace every {{key}} in html with the resolved value (empty string if missing). */
export function applyPlaceholders(html: string, values: Record<string, string>): string {
  // Dots are allowed so manual blanks can use the fill.<token> namespace.
  return html.replace(/\{\{\s*([a-z0-9_.]+)\s*\}\}/gi, (_m, k: string) => {
    const key = k.toLowerCase();
    return key in values ? values[key] : '';
  });
}
