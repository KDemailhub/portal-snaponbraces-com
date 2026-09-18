/**
 * delegation — the ONE way work is handed from one person to another.
 *
 * Rules that live here (and are also enforced in the database):
 *  - handing work over NEVER grants access. If the receiver cannot already see
 *    the project, the database refuses the row and we surface that refusal
 *    verbatim instead of silently widening access.
 *  - every status change is appended to delegation_history by a trigger, so the
 *    trail cannot be edited away from the app.
 *  - both sides are told: the receiver on hand-over, the giver on decline/done.
 */
import { supabase } from '@/integrations/supabase/client';
import { sendNotification } from '@/lib/notifications';
import { notificationLink } from '@/lib/notification-links';

export type DelegationEntity = 'task' | 'treatment_plan' | 'phase';
export type DelegationStatus = 'open' | 'accepted' | 'done' | 'declined' | 'superseded';

export interface DelegationRow {
  id: string;
  entity_type: DelegationEntity;
  entity_id: string;
  patient_id: string;
  assigned_by: string;
  assigned_to: string;
  status: DelegationStatus;
  note: string | null;
  due_at: string | null;
  decided_at: string | null;
  decision_note: string | null
  created_at: string;
}

const ENTITY_LABEL: Record<DelegationEntity, string> = {
  task: 'task',
  treatment_plan: 'plan',
  phase: 'phase',
};

/** Link the receiver should land on — never a dead end. */
function targetLink(row: Pick<DelegationRow, 'entity_type' | 'entity_id' | 'patient_id'>) {
  if (row.entity_type === 'treatment_plan') return notificationLink('plan', row.entity_id);
  return notificationLink('project', row.patient_id);
}

export async function createDelegation(input: {
  entityType: DelegationEntity;
  entityId: string;
  patientId: string;
  assignedBy: string;
  assignedTo: string;
  note?: string | null;
  dueAt?: string | null;
  /** Title shown in the notification, e.g. the plan or task name. */
  subject: string;
}): Promise<{ data: DelegationRow | null; error: string | null }> {
  // Any previous open hand-over of the same thing is superseded, so there is
  // never more than one person believing they own it.
  await supabase
    .from('delegations')
    .update({ status: 'superseded' })
    .eq('entity_type', input.entityType)
    .eq('entity_id', input.entityId)
    .in('status', ['open', 'accepted']);

  const { data, error } = await supabase
    .from('delegations')
    .insert({
      entity_type: input.entityType,
      entity_id: input.entityId,
      patient_id: input.patientId,
      assigned_by: input.assignedBy,
      assigned_to: input.assignedTo,
      note: input.note ?? null,
      due_at: input.dueAt ?? null,
    })
    .select('*')
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  const row = data as DelegationRow;

  await sendNotification({
    userId: row.assigned_to,
    eventType: 'delegation.assigned',
    placeholders: {
      subject: input.subject,
      kind: ENTITY_LABEL[input.entityType],
      note: input.note ?? '',
    },
    link: targetLink(row),
    patientId: row.patient_id,
    actorUserId: input.assignedBy,
  });

  return { data: row, error: null };
}

export async function decideDelegation(input: {
  row: DelegationRow;
  status: Extract<DelegationStatus, 'accepted' | 'done' | 'declined'>;
  actorUserId: string;
  decisionNote?: string | null;
  subject: string;
}): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('delegations')
    .update({
      status: input.status,
      decided_at: new Date().toISOString(),
      decision_note: input.decisionNote ?? null,
    })
    .eq('id', input.row.id);
  if (error) return { error: error.message };

  // The giver hears back on every outcome — otherwise this is just a field.
  await sendNotification({
    userId: input.row.assigned_by,
    eventType: input.status === 'declined' ? 'delegation.declined' : 'delegation.updated',
    placeholders: {
      subject: input.subject,
      kind: ENTITY_LABEL[input.row.entity_type],
      status: input.status,
      note: input.decisionNote ?? '',
    },
    link: targetLink(input.row),
    patientId: input.row.patient_id,
    actorUserId: input.actorUserId,
  });

  return { error: null };
}

/** Current hand-over for one thing, if any. */
export async function loadDelegation(entityType: DelegationEntity, entityId: string) {
  const { data } = await supabase
    .from('delegations')
    .select('*')
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .in('status', ['open', 'accepted', 'declined'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as DelegationRow | null) ?? null;
}
