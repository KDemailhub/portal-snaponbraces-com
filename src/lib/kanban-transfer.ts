/**
 * kanban-transfer — single entry-point for "move this card forward" or
 * "spawn a sibling card" actions from any Kanban board.
 *
 * Move = update the source row's status (logged via state-change ledger).
 * Copy = insert an entity_links row (`derived_from`) so downstream cards can
 *        trace ancestry, and optionally seed a sibling record (handled by the
 *        caller for module-specific spawn logic — we only record the link).
 */
import { supabase } from '@/integrations/supabase/client';
import { logStateChange, StateChangeEntity } from '@/lib/state-change';
import type { Database } from '@/integrations/supabase/types';
import { sendNotification } from '@/lib/notifications';

type PublicTable = keyof Database['public']['Tables'];

export type EntityKind =
  | 'production_job'
  | 'clinical_finding'
  | 'treatment_plan'
  | 'invoice'
  | 'appointment'
  | 'case_request'
  | 'phase'
  | 'aligner_treatment';

const TABLE_BY_KIND: Record<EntityKind, { table: PublicTable; statusField: string }> = {
  production_job: { table: 'production_jobs', statusField: 'current_stage' },
  clinical_finding: { table: 'clinical_findings', statusField: 'status' },
  treatment_plan: { table: 'treatment_plans', statusField: 'status' },
  invoice: { table: 'invoices', statusField: 'status' },
  appointment: { table: 'appointments', statusField: 'status' },
  case_request: { table: 'case_requests', statusField: 'status' },
  phase: { table: 'phases', statusField: 'status' },
  aligner_treatment: { table: 'aligner_treatments', statusField: 'status' },
};

export interface MoveCardInput {
  kind: EntityKind;
  id: string;
  patientId?: string | null;
  fromStatus: string;
  toStatus: string;
  reason?: string;
}

export async function moveCard(input: MoveCardInput) {
  const map = TABLE_BY_KIND[input.kind];
  const { error } = await (supabase.from(map.table) as any)
    .update({ [map.statusField]: input.toStatus })
    .eq('id', input.id);
  if (error) throw error;

  // Log via state-change ledger (best-effort; some kinds may not be allowlisted)
  try {
    await logStateChange({
      entity_type: input.kind as StateChangeEntity,
      entity_id: input.id,
      patient_id: input.patientId ?? null,
      action: 'kanban_move',
      reason: input.reason || `Moved ${input.fromStatus} → ${input.toStatus}`,
      old_value: input.fromStatus,
      new_value: input.toStatus,
    });
  } catch { /* swallow */ }

  // Emit a domain event so the LifecycleTimeline / reactions see the move.
  try {
    await supabase.rpc('emit_event' as never, {
      _event_type: 'kanban.card_moved',
      _aggregate_type: input.kind,
      _aggregate_id: input.id,
      _patient_id: input.patientId ?? null,
      _payload: {
        from_status: input.fromStatus,
        to_status: input.toStatus,
        reason: input.reason ?? null,
      } as never,
    } as never);
  } catch (e) {
    console.warn('[kanban-transfer.moveCard] emit failed', e);
  }

  // Notify the patient's primary user when a production job moves between
  // stages — production status was previously silent on the patient ledger.
  if (input.kind === 'production_job' && input.patientId) {
    try {
      const { data: pt } = await supabase
        .from('patients')
        .select('patient_name, user_id, primary_user_id')
        .eq('id', input.patientId)
        .maybeSingle();
      const target = (pt as any)?.primary_user_id || (pt as any)?.user_id;
      if (target) {
        await sendNotification({
          userId: target,
          eventType: 'production.stage_changed',
          patientId: input.patientId,
          placeholders: {
            patient_name: (pt as any)?.patient_name || 'patient',
            from_status: input.fromStatus,
            to_status: input.toStatus,
          },
          link: `/patients/${input.patientId}`,
        });
      }
    } catch (e) {
      console.warn('[kanban-transfer] production notify failed', e);
    }
  }
}

export interface CopyCardInput {
  fromKind: EntityKind;
  fromId: string;
  toKind: EntityKind;
  toId: string;
  relType?: string;
  metadata?: Record<string, unknown>;
}

export async function linkCards(input: CopyCardInput) {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('entity_links').insert({
    from_kind: input.fromKind,
    from_id: input.fromId,
    to_kind: input.toKind,
    to_id: input.toId,
    rel_type: input.relType || 'derived_from',
    metadata: input.metadata || {},
    created_by: u.user?.id,
  } as never);
  if (error && !String(error.message).includes('duplicate')) throw error;
}

export interface CardHistoryHop {
  direction: 'in' | 'out';
  rel: string;
  kind: string;
  id: string;
  at: string;
}

export async function getCardHistory(kind: EntityKind | string, id: string): Promise<CardHistoryHop[]> {
  const { data } = await (supabase as any)
    .from('v_card_history')
    .select('hops')
    .eq('entity_kind', kind)
    .eq('entity_id', id);
  if (!data) return [];
  const all: CardHistoryHop[] = [];
  for (const row of data) {
    const hops = (row as any).hops as CardHistoryHop[] | null;
    if (Array.isArray(hops)) all.push(...hops);
  }
  return all.sort((a, b) => (a.at < b.at ? -1 : 1));
}
