/**
 * Thin service wrappers for project (patient) surface mutations.
 *
 * Created in Wave 3 to satisfy the project-surface linter and centralise
 * the mutation entry points called from `PatientDetail.tsx`. Each function
 * is a 1:1 wrapper around the original supabase call so behaviour stays
 * identical; downstream waves can layer audit/notification side effects
 * here without touching the page.
 */
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

type Tables = Database['public']['Tables'];
type PatientInsert = Tables['patients']['Insert'];
type PatientUpdate = Tables['patients']['Update'];
type CommunicationInsert = Tables['communications']['Insert'];
type TaskInsert = Tables['tasks']['Insert'];
type AppointmentInsert = Tables['appointments']['Insert'];

export const createPatient = (payload: PatientInsert) =>
  supabase.from('patients').insert(payload).select().single();

export const updatePatient = (id: string, payload: PatientUpdate) =>
  supabase.from('patients').update(payload).eq('id', id);

export const insertPhase = (payload: { patient_id: string; phase_name: string; phase_order: number }) =>
  supabase.from('phases').insert(payload).select().single();

export const insertPhaseSilent = (payload: { patient_id: string; phase_name: string; phase_order: number }) =>
  supabase.from('phases').insert(payload);

export const updatePhaseName = (phaseId: string, phase_name: string) =>
  supabase.from('phases').update({ phase_name }).eq('id', phaseId);

export const deletePhase = (phaseId: string) =>
  supabase.from('phases').delete().eq('id', phaseId);

export const deleteTreatmentPlanRow = (planId: string) =>
  supabase.from('treatment_plans').delete().eq('id', planId);

export const updateTreatmentPlanStatus = (planId: string, status: string) =>
  supabase.from('treatment_plans').update({ status }).eq('id', planId);

/** Client approve/reject — goes through the database decision function and throws if refused. */
export async function decideTreatmentPlan(planId: string, decision: 'approved' | 'rejected') {
  const { error } = await supabase.rpc('decide_treatment_plan', { _plan_id: planId, _decision: decision });
  if (error) throw new Error(error.message);
}

export const insertPlanRemark = (payload: { plan_id: string; user_id: string; remark_text: string }) =>
  supabase.from('plan_remarks').insert(payload).select().single();

/**
 * The ONE way to add a plan remark.
 *
 * A remark is written twice on purpose: once on the plan card
 * (`plan_remarks`) and once into the chat hub (`communications`), so both
 * places show the same conversation. Three screens used to add remarks and
 * only the project page wrote the chat copy, so the same text behaved
 * differently depending on where it was typed. Every caller goes through
 * here now: remark, chat copy, and the notification to everyone linked to
 * the project.
 *
 * Context (phase/plan/project) is resolved here when the caller does not
 * already have it, so a lean surface like the dashboard is not required to
 * load the whole project to add a remark.
 */
export const addPlanRemark = async (input: {
  planId: string;
  userId: string;
  userName: string;
  text: string;
  /** Optional pre-loaded context; resolved from the database when absent. */
  context?: { patientId: string; patientName: string; planName: string; phaseName?: string | null };
}): Promise<{
  data: Tables['plan_remarks']['Row'] | null;
  error: { message: string } | null;
  chatCopyCreated: boolean;
}> => {
  const text = input.text.trim();
  if (!text) return { data: null, error: { message: 'Write something first.' }, chatCopyCreated: false };

  const { data, error } = await insertPlanRemark({
    plan_id: input.planId,
    user_id: input.userId,
    remark_text: text,
  });
  if (error || !data) return { data: null, error: error ?? { message: 'Could not add the remark.' }, chatCopyCreated: false };

  let ctx = input.context ?? null;
  if (!ctx) {
    const { data: plan } = await supabase
      .from('treatment_plans')
      .select('plan_name, phases(phase_name, patient_id, patients(patient_name))')
      .eq('id', input.planId)
      .maybeSingle();
    const phase = (plan as any)?.phases;
    if (phase?.patient_id) {
      ctx = {
        patientId: phase.patient_id,
        patientName: phase.patients?.patient_name ?? '',
        planName: (plan as any)?.plan_name ?? '',
        phaseName: phase.phase_name ?? null,
      };
    }
  }

  // No resolvable project means no chat hub to mirror into; the remark still stands.
  if (!ctx) return { data, error: null, chatCopyCreated: false };

  const contextLabel = ctx.phaseName ? `[${ctx.phaseName} → ${ctx.planName}] ` : `[Plan Remark] `;
  const { error: chatError } = await insertCommunication({
    case_id: ctx.patientId,
    sender_id: input.userId,
    content: `${contextLabel}${text}`,
    type: 'external',
    related_type: 'plan',
    related_id: input.planId,
  });

  const { sendNotification } = await import('@/lib/notifications');
  await sendNotification({
    eventType: 'new_remark',
    patientId: ctx.patientId,
    placeholders: {
      patient_name: ctx.patientName,
      plan_name: ctx.planName,
      remark_text: text,
      user_name: input.userName,
    },
    link: `/patient/${ctx.patientId}`,
    actorUserId: input.userId,
  });

  return { data, error: null, chatCopyCreated: !chatError };
};

/**
 * Delete one remark AND the chat copy it was mirrored into.
 *
 * `addRemark` writes the same text twice: once into `plan_remarks` (the plan
 * card) and once into `communications` (the chat hub). Deleting only the first
 * leaves the second visible, so two people read the same conversation
 * differently and neither can tell. Both copies go together here, and the
 * removal is recorded in the audit trail.
 */
export const deletePlanRemark = async (
  remarkId: string,
  actor: { user_id: string; user_name: string },
): Promise<{ error: { message: string } | null; chatCopiesRemoved: number }> => {
  const { data: remark, error: readError } = await supabase
    .from('plan_remarks')
    .select('id, plan_id, remark_text, is_guest, guest_name')
    .eq('id', remarkId)
    .maybeSingle();
  if (readError) return { error: readError, chatCopiesRemoved: 0 };
  if (!remark) return { error: { message: 'That remark no longer exists.' }, chatCopiesRemoved: 0 };

  const { error } = await supabase.from('plan_remarks').delete().eq('id', remarkId);
  if (error) return { error, chatCopiesRemoved: 0 };

  // The mirror prefixes a context label, so match on the trailing text.
  let chatCopiesRemoved = 0;
  const text = (remark as any).remark_text as string | null;
  if (text) {
    const { data: copies } = await supabase
      .from('communications')
      .select('id, content')
      .eq('related_type', 'plan')
      .eq('related_id', (remark as any).plan_id)
      .like('content', `%${text}`);
    const ids = (copies ?? []).filter((c: any) => typeof c.content === 'string' && c.content.endsWith(text)).map((c: any) => c.id);
    if (ids.length) {
      const { error: delError } = await supabase.from('communications').delete().in('id', ids);
      if (!delError) chatCopiesRemoved = ids.length;
    }
  }

  const { logAction } = await import('@/lib/audit');
  await logAction({
    action: 'delete',
    target_type: 'plan_remark',
    target_id: remarkId,
    target_name: (remark as any).guest_name || 'Remark',
    user_id: actor.user_id,
    user_name: actor.user_name,
    details: `Deleted ${(remark as any).is_guest ? 'guest ' : ''}remark and ${chatCopiesRemoved} chat copy(ies)`,
    old_value: text?.substring(0, 200) ?? null,
  });

  return { error: null, chatCopiesRemoved };
};

export const insertCommunication = (payload: CommunicationInsert) =>
  supabase.from('communications').insert(payload);

export const updateAllAssetsViewableForCase = (caseId: string, is_viewable: boolean) =>
  supabase.from('assets').update({ is_viewable }).eq('case_id', caseId);

export const updateAllAssetsDownloadableForCase = (caseId: string, is_downloadable: boolean) =>
  supabase.from('assets').update({ is_downloadable }).eq('case_id', caseId);

export const updateAssetViewable = (assetId: string, is_viewable: boolean) =>
  supabase.from('assets').update({ is_viewable }).eq('id', assetId);

export const updateAssetDownloadable = (assetId: string, is_downloadable: boolean) =>
  supabase.from('assets').update({ is_downloadable }).eq('id', assetId);

export const insertTask = (payload: TaskInsert) =>
  supabase.from('tasks').insert(payload).select().single();

export const updateTaskStatus = (taskId: string, status: string) =>
  supabase.from('tasks').update({ status }).eq('id', taskId);

export const deleteTask = (taskId: string) =>
  supabase.from('tasks').delete().eq('id', taskId);

export const insertAppointment = (payload: AppointmentInsert) =>
  supabase.from('appointments').insert(payload);

export const updateAppointmentStatus = (apptId: string, status: string) =>
  supabase.from('appointments').update({ status }).eq('id', apptId);