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
  // Pull patient if not provided.
  let patient: any = opts.patient;
  if (!patient) {
    const { data } = await supabase
      .from('patients')
      .select('patient_name, doctor_name, patient_age, patient_sex')
      .eq('id', patientId)
      .maybeSingle();
    patient = data || {};
  }

  const [findingsRes, proceduresRes, planRes, brandingRes] = await Promise.all([
    supabase.from('clinical_findings')
      .select('tooth_numbers, finding_description, icd10_codes')
      .eq('patient_id', patientId).eq('is_deleted', false)
      .order('created_at', { ascending: false }),
    supabase.from('procedure_records')
      .select('tooth_numbers, procedure_name, procedure_code')
      .eq('patient_id', patientId).eq('is_deleted', false)
      .order('created_at', { ascending: false }),
    opts.treatmentOptionId
      ? supabase.from('treatment_plan_options').select('option_name, procedures').eq('id', opts.treatmentOptionId).maybeSingle()
      : supabase.from('treatment_plans').select('plan_name, notes').eq('is_deleted', false).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('app_settings').select('value').eq('key', 'org_profile').maybeSingle(),
  ]);

  const findings = findingsRes.data || [];
  const procedures = proceduresRes.data || [];
  const plan: any = planRes?.data || {};
  const brandingRaw: any = brandingRes?.data?.value || {};
  const branding = {
    brand_name: brandingRaw.brand_name || brandingRaw.clinic_name || 'Snap-on Braces',
    clinic_name: brandingRaw.clinic_name || brandingRaw.brand_name || 'Snap-on Braces',
    lab_name: brandingRaw.lab_name || brandingRaw.brand_name || '',
    phone: brandingRaw.phone || '',
    address: brandingRaw.address || '',
  };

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
    phone: '',
    email: '',
    doctor_name: patient?.doctor_name || 'Dr.',
    clinic_name: branding.brand_name || branding.clinic_name || 'Snap-on Braces',
    clinic_phone: branding.phone || '',
    clinic_address: branding.address || '',
    lab_name: branding.lab_name || branding.brand_name || 'Snap-on Braces',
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
