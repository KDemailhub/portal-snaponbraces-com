/**
 * Production Service — wrappers for production_jobs / shipments / case_requests
 * mutations so surface pages stay declarative and every write emits a
 * domain_events row for audit + reactions.
 */
import { supabase } from '@/integrations/supabase/client';

async function emit(eventType: string, aggregateType: string, aggregateId: string, patientId?: string | null, payload?: Record<string, unknown>) {
  try {
    await supabase.rpc('emit_event' as never, {
      _event_type: eventType,
      _aggregate_type: aggregateType,
      _aggregate_id: aggregateId,
      _patient_id: patientId ?? null,
      _payload: (payload ?? {}) as never,
    } as never);
  } catch (e) {
    console.warn('[production.emit] failed', eventType, e);
  }
}

export async function getActiveJobsByAssignee() {
  const { data } = await supabase
    .from('production_jobs')
    .select('id, assigned_designer, assigned_technician, status, priority, expected_ship_date')
    .eq('is_deleted', false)
    .neq('status', 'completed')
    .neq('status', 'cancelled');
  return data ?? [];
}

export async function updateCaseStatus(
  id: string,
  newStatus: string,
  history: Array<Record<string, unknown>>,
  meta?: { patientId?: string | null; previousStatus?: string | null }
) {
  // Source-state guarded: a repeated / stale transition must match zero rows so
  // the domain event below cannot fire twice.
  let q = supabase
    .from('case_requests')
    .update({ status: newStatus, history } as never)
    .eq('id', id);
  if (meta?.previousStatus) q = q.eq('status', meta.previousStatus);
  const { data, error } = await q.select('id').limit(1);
  if (error) return { saved: false as const, error: error.message };
  if (!data || data.length === 0) {
    const { STALE_TRANSITION_MESSAGE } = await import('@/lib/guarded-transition');
    return { saved: false as const, error: STALE_TRANSITION_MESSAGE };
  }
  await emit('case.status_changed', 'case_request', id, meta?.patientId ?? null, {
    new_status: newStatus,
    previous_status: meta?.previousStatus ?? null,
  });
  return { saved: true as const };
}

/**
 * Every writer below asks the row back and refuses to emit its event when
 * nothing was written. A refused write returns no error and no row, so an
 * error-only check used to fan out notifications for a change that never
 * happened.
 */
export async function createShipment(payload: Record<string, unknown>, opts?: { patientId?: string | null }) {
  const { data, error } = await supabase
    .from('shipments')
    .insert(payload as never)
    .select()
    .single();
  if (error || !data) return { saved: false as const, error: error?.message ?? 'The shipment was not created — you may not have permission to dispatch.' };
  // The database owns shipment lifecycle events and derives each project from
  // the linked jobs. Emitting here duplicated those events with missing scope.
  return { saved: true as const, data };
}

export async function updateShipment(id: string, updates: Record<string, unknown>, meta?: { eventType?: string; patientId?: string | null }) {
  if (updates.status === 'delivered') {
    const { data, error } = await supabase.rpc('deliver_shipment', {
      _shipment_id: id,
      _delivery_date: typeof updates.delivery_date === 'string'
        ? updates.delivery_date : new Date().toISOString().slice(0, 10),
    });
    if (error || !data) return { saved: false as const, error: error?.message ?? 'Delivery was not recorded.' };
    return { saved: true as const };
  }
  const { data, error } = await supabase
    .from('shipments')
    .update(updates as never)
    .eq('id', id)
    .select('id');
  if (error) return { saved: false as const, error: error.message };
  if (!data || data.length === 0) return { saved: false as const, error: 'The shipment was not updated — it may have changed already, or you may not have permission.' };
  await emit(meta?.eventType ?? 'shipment.updated', 'shipment', id, meta?.patientId ?? null, {
    status: updates.status,
  });
  return { saved: true as const };
}

export async function updateProductionJob(id: string, updates: Record<string, unknown>, meta?: { patientId?: string | null; eventType?: string }) {
  const { data, error } = await supabase
    .from('production_jobs')
    .update(updates as never)
    .eq('id', id)
    .select('id');
  if (error) return { saved: false as const, error: error.message };
  if (!data || data.length === 0) return { saved: false as const, error: 'The job was not updated — it may have moved already, or you may not have permission.' };
  await emit(meta?.eventType ?? 'job.updated', 'production_job', id, meta?.patientId ?? null, {
    current_stage: updates.current_stage,
    status: updates.status,
  });
  return { saved: true as const };
}

export async function createProductionJob(payload: Record<string, unknown>, opts?: { patientId?: string | null }) {
  const { data, error } = await supabase
    .from('production_jobs')
    .insert(payload as never)
    .select('id')
    .single();
  if (error || !data) return { saved: false as const, error: error?.message ?? 'The job was not created — you may not have permission for this project.' };
  await emit('job.created', 'production_job', (data as { id: string }).id, opts?.patientId ?? null, {
    job_type: payload.job_type,
    current_stage: payload.current_stage,
    case_request_id: payload.case_request_id,
  });
  return { saved: true as const, data };
}
