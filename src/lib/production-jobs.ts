/**
 * Production Job helpers — bridge between approved clinical plans and
 * the manufacturing pipeline.
 *
 * Used by:
 *   - PatientDetail "Send to production" button
 *   - case-conversion auto-creation (passes through this for consistency)
 *   - future event-dispatcher reaction handlers
 */
import { supabase } from '@/integrations/supabase/client';

export interface SendToProductionInput {
  planId: string;
  phaseId: string | null;
  patientId: string;
  caseRequestId?: string | null;
  jobType?: string;
  archScope?: string | null;
  toothSelection?: unknown;
  clinicalNotes?: string | null;
  dueDate?: string | null;
  inheritedFromEventId?: string | null;
  createdBy: string;
  /** Aligner-specific: distinct upper/lower aligner counts. */
  upperAlignerCount?: number | null;
  lowerAlignerCount?: number | null;
}

export interface SendToProductionResult {
  jobId: string;
  created: boolean;   // false if an existing job was returned
}

/**
 * Idempotently create a production job for a treatment plan.
 * If a non-deleted job already exists for the plan, returns it.
 */
export async function sendPlanToProduction(
  input: SendToProductionInput,
): Promise<SendToProductionResult> {
  // Idempotency check
  const { data: existing } = await supabase
    .from('production_jobs')
    .select('id')
    .eq('treatment_plan_id', input.planId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (existing?.id) {
    return { jobId: existing.id, created: false };
  }

  const inferredType = (input.jobType || '').toLowerCase();
  const jobType = inferredType.includes('aligner') ? 'aligner'
    : inferredType.includes('retainer') ? 'retainer'
    : inferredType.includes('splint') ? 'splint'
    : inferredType.includes('model') ? 'model'
    : inferredType || 'other';

  const upper = Number.isFinite(input.upperAlignerCount as number) ? Number(input.upperAlignerCount) : null;
  const lower = Number.isFinite(input.lowerAlignerCount as number) ? Number(input.lowerAlignerCount) : null;
  const totalStages = (upper ?? 0) + (lower ?? 0) || 14;

  const payload: Record<string, unknown> = {
    treatment_plan_id: input.planId,
    phase_id: input.phaseId,
    patient_id: input.patientId,
    case_request_id: input.caseRequestId ?? null,
    job_type: jobType,
    arch: input.archScope || (upper && !lower ? 'upper' : !upper && lower ? 'lower' : 'both'),
    upper_aligner_count: upper,
    lower_aligner_count: lower,
    stage_count: totalStages,
    status: 'in_progress',
    current_stage: 'queued',
    tooth_selection: input.toothSelection ?? null,
    clinical_notes: input.clinicalNotes ?? null,
    due_date: input.dueDate ?? null,
    inherited_from_event_id: input.inheritedFromEventId ?? null,
    created_by: input.createdBy,
  };

  const { data: job, error } = await supabase
    .from('production_jobs')
    .insert(payload as never)
    .select('id')
    .single();
  if (error || !job) throw error || new Error('Failed to create production job');

  // Seed default stage rows so the Kanban can render the standard pipeline
  const stages = [
    'queued', 'in_progress', 'qc', 'ready_dispatch', 'dispatched', 'delivered',
  ];
  await supabase.from('production_stages').insert(
    stages.map((s, i) => ({
      job_id: job.id,
      stage_name: s,
      stage_order: i,
      status: i === 0 ? 'in_progress' : 'pending',
      ...(i === 0 ? { started_at: new Date().toISOString() } : {}),
    })) as never,
  );

  return { jobId: job.id, created: true };
}

/**
 * Best-effort emission of a domain event for downstream reactions.
 * Failures are swallowed (event bus is additive — never breaks the caller).
 */
export async function emitDomainEvent(
  eventType: string,
  aggregateType: string,
  aggregateId: string,
  patientId: string | null,
  payload: Record<string, unknown> = {},
): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc('emit_event', {
      _event_type: eventType,
      _aggregate_type: aggregateType,
      _aggregate_id: aggregateId,
      _patient_id: patientId,
      _payload: payload as never,
      _caused_by: null,
    } as never);
    if (error) {
      console.warn('emit_event failed', error);
      return null;
    }
    return (data as string) || null;
  } catch (e) {
    console.warn('emit_event threw', e);
    return null;
  }
}
