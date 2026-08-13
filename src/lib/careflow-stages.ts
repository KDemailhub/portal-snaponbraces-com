// CareFlow stage derivation — turns relational data into a unified patient timeline.
import { supabase } from '@/integrations/supabase/client';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { BOOKED_STATUSES } from '@/lib/appointment-status';

export type StageStatus = 'done' | 'current' | 'blocked' | 'pending';

export type StageId =
  | 'inquiry' | 'consult' | 'records' | 'diagnosis' | 'consent'
  | 'estimate' | 'payment' | 'rx' | 'design' | 'approval'
  | 'manufacturing' | 'insertion' | 'review' | 'refinement'
  | 'retention' | 'recall';

export interface Stage {
  id: StageId;
  label: string;
  status: StageStatus;
  meta?: string;
  daysInStage?: number;
  slaTarget?: number; // days
}

export interface CareFlowSnapshot {
  stages: Stage[];
  currentStageId: StageId;
  patientId: string;
  caseRequestId?: string;
}

const STAGE_DEFS: { id: StageId; label: string; sla: number }[] = [
  { id: 'inquiry', label: 'Inquiry', sla: 1 },
  { id: 'consult', label: 'Consult', sla: 3 },
  { id: 'records', label: 'Photos & Scans', sla: 2 },
  { id: 'diagnosis', label: 'Diagnosis', sla: 2 },
  { id: 'consent', label: 'Consent', sla: 2 },
  { id: 'estimate', label: 'Estimate', sla: 2 },
  { id: 'payment', label: 'Payment', sla: 5 },
  { id: 'rx', label: 'Rx → Lab', sla: 1 },
  { id: 'design', label: 'Design', sla: 4 },
  { id: 'approval', label: 'Approval', sla: 2 },
  { id: 'manufacturing', label: 'Manufacturing', sla: 7 },
  { id: 'insertion', label: 'Insertion', sla: 3 },
  { id: 'review', label: 'Review', sla: 30 },
  { id: 'refinement', label: 'Refinement', sla: 14 },
  { id: 'retention', label: 'Retention', sla: 30 },
  { id: 'recall', label: 'Recall', sla: 180 },
];

const daysSince = (iso?: string | null) => {
  if (!iso) return undefined;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
};

export async function buildCareFlow(patientId: string): Promise<CareFlowSnapshot> {
  const [
    { data: caseReq },
    { data: findings },
    { data: consents },
    { data: invoices },
    { data: receipts },
    { data: jobs },
    { data: appts },
    { data: assets },
    { data: procedures },
    { data: plans },
  ] = await Promise.all([
    supabase.from('case_requests').select('id, status, created_at, converted_at').eq('patient_id', patientId).order('created_at', { ascending: true }).limit(1).maybeSingle(),
    supabase.from('clinical_findings').select('id, created_at').eq('patient_id', patientId).eq('is_deleted', false).limit(1),
    supabase.from('patient_consents').select('id, signed_at, status').eq('patient_id', patientId).eq('is_deleted', false),
    supabase.from('invoices').select('id, status, amount_usd, balance_due, created_at').eq('patient_id', patientId).eq('is_deleted', false).or(EXCLUDE_ESTIMATES),
    supabase.from('receipts').select('id, payment_date, invoice_id'),
    supabase.from('production_jobs').select('id, status, current_stage, created_at, actual_ship_date, expected_ship_date').eq('patient_id', patientId).eq('is_deleted', false),
    supabase.from('appointments').select('id, status, appointment_date, type').eq('patient_id', patientId).eq('is_deleted', false),
    supabase.from('assets').select('id, category, created_at').eq('related_id', patientId).eq('is_deleted', false).limit(1),
    supabase.from('procedure_records').select('id, status, completed_at').eq('patient_id', patientId).eq('is_deleted', false),
    supabase.from('treatment_plans').select('id, is_finalized, status, created_at, phase_id, phases!inner(patient_id)').eq('phases.patient_id', patientId).eq('is_deleted', false),
  ]);

  const map: Record<StageId, { status: StageStatus; meta?: string; daysInStage?: number }> = {} as never;

  // 1. Inquiry — case request exists
  map.inquiry = caseReq
    ? { status: 'done', meta: `Submitted ${daysSince(caseReq.created_at)}d ago`, daysInStage: daysSince(caseReq.created_at) }
    : { status: 'pending' };

  // 2. Consult — first appointment booked or completed
  const consult = appts?.find((a) =>
    [...BOOKED_STATUSES, 'completed'].includes(a.status || ''));
  map.consult = consult
    ? { status: consult.status === 'completed' ? 'done' : 'current', meta: consult.appointment_date }
    : { status: caseReq ? 'pending' : 'pending' };

  // 3. Records — assets uploaded
  map.records = (assets && assets.length > 0)
    ? { status: 'done', meta: `${assets.length}+ files` }
    : { status: 'pending' };

  // 4. Diagnosis — clinical findings exist
  map.diagnosis = (findings && findings.length > 0)
    ? { status: 'done', meta: 'Findings recorded' }
    : { status: 'pending' };

  // 5. Consent — signed consent
  const signedConsents = consents?.filter((c) => c.signed_at);
  map.consent = signedConsents && signedConsents.length > 0
    ? { status: 'done', meta: `${signedConsents.length} signed` }
    : consents && consents.length > 0
    ? { status: 'current', meta: 'Awaiting signature' }
    : { status: 'pending' };

  // 6. Estimate — any invoice exists
  const estimateInv = invoices?.find((i) => i.status !== 'cancelled');
  map.estimate = estimateInv ? { status: 'done', meta: `$${Number(estimateInv.amount_usd).toFixed(0)}` } : { status: 'pending' };

  // 7. Payment — at least one paid/partially_paid invoice OR any receipt
  const invoiceIds = new Set((invoices || []).map((i) => i.id));
  const payments = (receipts || []).filter((r) => invoiceIds.has(r.invoice_id));
  const fullyPaid = invoices?.every((i) => i.status === 'paid' || (Number(i.balance_due ?? 0) <= 0)) && (invoices?.length ?? 0) > 0;
  map.payment = fullyPaid
    ? { status: 'done', meta: 'Paid in full' }
    : payments.length > 0
    ? { status: 'current', meta: `${payments.length} payment(s)` }
    : estimateInv
    ? { status: 'pending', meta: 'Awaiting payment' }
    : { status: 'pending' };

  // 8. Rx → Lab — production job created
  const job = jobs?.[0];
  map.rx = job
    ? { status: 'done', meta: `Job ${job.id.slice(0, 6)}` }
    : { status: 'pending' };

  // 9. Design — production job in design stage
  const designStages = ['design', 'designing', 'planning'];
  map.design = job && designStages.some((s) => (job.current_stage || '').toLowerCase().includes(s))
    ? { status: 'current', meta: job.current_stage || undefined }
    : job ? { status: 'done' } : { status: 'pending' };

  // 10. Approval — plan finalized
  const finalizedPlan = (plans || []).find((p) => p.is_finalized);
  map.approval = finalizedPlan
    ? { status: 'done', meta: 'Plan finalized' }
    : (plans && plans.length > 0)
    ? { status: 'current', meta: 'Awaiting approval' }
    : { status: 'pending' };

  // 11. Manufacturing
  const mfgStages = ['manufactur', 'production', 'printing', 'milling'];
  map.manufacturing = job && mfgStages.some((s) => (job.current_stage || '').toLowerCase().includes(s))
    ? { status: 'current', meta: job.current_stage || undefined }
    : job?.actual_ship_date
    ? { status: 'done' }
    : job ? { status: 'pending' } : { status: 'pending' };

  // 12. Insertion — completed procedure
  const insertion = procedures?.find((p) => p.status === 'completed');
  map.insertion = insertion ? { status: 'done', meta: 'Inserted' } : { status: 'pending' };

  // 13. Review — review-type appointment
  const review = appts?.find((a) => (a.type || '').toLowerCase().includes('review'));
  map.review = review ? { status: review.status === 'completed' ? 'done' : 'current' } : { status: 'pending' };

  // 14-16. Refinement, Retention, Recall — rough heuristics from job history / appts
  map.refinement = (jobs?.length ?? 0) > 1 ? { status: 'current', meta: 'Refinement job' } : { status: 'pending' };
  map.retention = insertion && map.review.status === 'done' ? { status: 'current' } : { status: 'pending' };
  const recall = appts?.find((a) => (a.type || '').toLowerCase().includes('recall'));
  map.recall = recall ? { status: 'current' } : { status: 'pending' };

  // Build ordered stage list and pick the first non-done as "current"
  const stages: Stage[] = STAGE_DEFS.map((def) => ({
    id: def.id,
    label: def.label,
    slaTarget: def.sla,
    status: map[def.id]?.status ?? 'pending',
    meta: map[def.id]?.meta,
    daysInStage: map[def.id]?.daysInStage,
  }));

  let currentStageId: StageId = 'inquiry';
  const firstNotDone = stages.find((s) => s.status !== 'done');
  if (firstNotDone) {
    currentStageId = firstNotDone.id;
    if (firstNotDone.status === 'pending') firstNotDone.status = 'current';
  } else {
    currentStageId = 'recall';
  }

  return { stages, currentStageId, patientId, caseRequestId: caseReq?.id };
}

export const STAGE_LABELS: Record<StageId, string> = Object.fromEntries(
  STAGE_DEFS.map((s) => [s.id, s.label])
) as Record<StageId, string>;
