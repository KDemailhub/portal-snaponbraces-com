/**
 * Aligner service — thin client over Supabase for aligner treatments.
 * - Creates treatments + pre-populates the entire `aligner_changes` series.
 * - Reschedules future due dates via `reschedule_aligner_series`.
 * - Manages team tagging (primary doctor, secondary team, designer).
 * - Emits scoped notifications to tagged team members on lifecycle events.
 */
import { supabase } from '@/integrations/supabase/client';
import { notify } from '@/lib/notify';

export type Arch = 'upper' | 'lower' | 'both';

export interface CreateTreatmentInput {
  patient_id: string;
  plan_id?: string | null;
  arch: Arch;
  total_aligners: number;
  days_per_aligner: number;
  start_date: string;
  source?: 'manual' | 'plan_feasibility' | 'voice';
  notes?: string;
  primary_doctor_id?: string | null;
  secondary_user_ids?: string[];
  assigned_designer_id?: string | null;
  notify_patient?: boolean;
  notify_doctor?: boolean;
}

export interface AlignerTreatment {
  id: string;
  patient_id: string;
  arch: Arch;
  total_aligners: number;
  current_aligner_number: number;
  start_date: string;
  days_per_aligner: number;
  status: 'active' | 'paused' | 'completed' | 'cancelled' | 'superseded';
  source: string;
  plan_id: string | null;
  notes: string | null;
  primary_doctor_id: string | null;
  secondary_user_ids: string[];
  assigned_designer_id: string | null;
  notify_patient: boolean;
  notify_doctor: boolean;
  superseded_from?: string | null;
  superseded_by?: string | null;
}

export interface AlignerChange {
  id: string;
  treatment_id: string;
  aligner_number: number;
  due_date: string;
  confirmed_at: string | null;
  confirmed_via: string | null;
  notes: string | null;
  photo_url: string | null;
}

function addDaysISO(iso: string, days: number): string {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function uniqueIds(ids: (string | null | undefined)[]): string[] {
  return Array.from(new Set(ids.filter((x): x is string => !!x)));
}

async function notifyTeam(opts: {
  recipients: string[];
  title: string;
  body: string;
  link: string;
}) {
  const ids = uniqueIds(opts.recipients);
  if (ids.length === 0) return;
  // Route through notify() so per-user notification settings + email
  // templates apply (instead of writing raw rows that bypass the pipeline).
  await notify({
    eventType: 'aligner_team_update',
    placeholders: { title: opts.title, body: opts.body },
    link: opts.link,
    to: { userIds: ids },
  });
}

export async function createAlignerTreatment(input: CreateTreatmentInput) {
  const { data: { user } } = await supabase.auth.getUser();
  const { data: t, error } = await supabase
    .from('aligner_treatments')
    .insert({
      patient_id: input.patient_id,
      plan_id: input.plan_id ?? null,
      arch: input.arch,
      total_aligners: input.total_aligners,
      days_per_aligner: input.days_per_aligner,
      start_date: input.start_date,
      source: input.source ?? 'manual',
      notes: input.notes ?? null,
      created_by: user?.id ?? null,
      primary_doctor_id: input.primary_doctor_id ?? user?.id ?? null,
      secondary_user_ids: input.secondary_user_ids ?? [],
      assigned_designer_id: input.assigned_designer_id ?? null,
      notify_patient: input.notify_patient ?? true,
      notify_doctor: input.notify_doctor ?? true,
    } as never)
    .select()
    .single();
  if (error) {
    // Friendlier error for the partial-unique (one active per arch) constraint
    const msg = String((error as { message?: string }).message ?? '');
    if (msg.toLowerCase().includes('unique') || (error as { code?: string }).code === '23505') {
      throw new Error(`An active ${input.arch} treatment already exists for this patient. Use "Start refinement" to replace it.`);
    }
    throw error;
  }

  const rows = Array.from({ length: input.total_aligners }, (_, i) => ({
    treatment_id: (t as { id: string }).id,
    aligner_number: i + 1,
    due_date: addDaysISO(input.start_date, i * input.days_per_aligner),
  }));
  const { error: cErr } = await supabase.from('aligner_changes').insert(rows);
  if (cErr) throw cErr;

  // Notify the tagged team
  const treatment = t as AlignerTreatment;
  const { data: pat } = await supabase.from('patients').select('patient_name').eq('id', input.patient_id).maybeSingle();
  const name = pat?.patient_name ?? 'patient';
  await notifyTeam({
    recipients: [treatment.primary_doctor_id, treatment.assigned_designer_id, ...(treatment.secondary_user_ids ?? [])].filter((id): id is string => !!id),
    title: 'Added to aligner treatment',
    body: `${name}: ${input.total_aligners} aligners every ${input.days_per_aligner} days (${input.arch}).`,
    link: `/patient/${input.patient_id}?tab=aligners`,
  });

  return treatment;
}

export async function listActiveTreatments(patient_id: string) {
  const { data, error } = await supabase
    .from('aligner_treatments')
    .select('*')
    .eq('patient_id', patient_id)
    .eq('status', 'active')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as AlignerTreatment[];
}

/** All treatments for a patient (active + paused + completed + superseded + cancelled). */
export async function listAllTreatments(patient_id: string) {
  const { data, error } = await supabase
    .from('aligner_treatments')
    .select('*')
    .eq('patient_id', patient_id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as AlignerTreatment[];
}

/** Link / change / clear the workbench plan associated with a treatment. */
export async function linkPlanToTreatment(treatment_id: string, plan_id: string | null) {
  const { error } = await supabase
    .from('aligner_treatments')
    .update({ plan_id } as never)
    .eq('id', treatment_id);
  if (error) throw error;
}

/** All non-cancelled plans for a patient — used in the link picker. */
export async function listPlansForPatient(patient_id: string): Promise<Array<{ id: string; plan_name: string; status: string | null }>> {
  const { data: phases } = await supabase
    .from('phases').select('id').eq('patient_id', patient_id).eq('is_deleted', false);
  const phaseIds = (phases ?? []).map((p: { id: string }) => p.id);
  if (phaseIds.length === 0) return [];
  const { data } = await supabase
    .from('treatment_plans')
    .select('id, plan_name, status')
    .in('phase_id', phaseIds)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false });
  return (data ?? []) as Array<{ id: string; plan_name: string; status: string | null }>;
}

/** Aligner-tagged assets for a given treatment (uploaded via the change action panel). */
export async function listTreatmentAssets(treatment_id: string) {
  const { data, error } = await supabase
    .from('assets')
    .select('id, file_url, original_name, file_type, created_at, tags')
    .eq('related_id', treatment_id)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getTreatment(treatment_id: string) {
  const { data, error } = await supabase
    .from('aligner_treatments')
    .select('*')
    .eq('id', treatment_id)
    .maybeSingle();
  if (error) throw error;
  return (data ?? null) as unknown as AlignerTreatment | null;
}

export async function listChanges(treatment_id: string) {
  const { data, error } = await supabase
    .from('aligner_changes')
    .select('*')
    .eq('treatment_id', treatment_id)
    .order('aligner_number', { ascending: true });
  if (error) throw error;
  return (data ?? []) as AlignerChange[];
}

export async function confirmChangeDoctor(treatment_id: string, aligner_number: number, on: string) {
  const { error } = await supabase.rpc('reschedule_aligner_series', {
    _treatment_id: treatment_id,
    _confirmed_aligner: aligner_number,
    _confirmed_on: on,
  } as never);
  if (error) throw error;
}

export async function updateTeam(treatment_id: string, team: {
  primary_doctor_id?: string | null;
  secondary_user_ids?: string[];
  assigned_designer_id?: string | null;
  notify_patient?: boolean;
  notify_doctor?: boolean;
}) {
  const { error, data } = await supabase
    .from('aligner_treatments')
    .update(team as never)
    .eq('id', treatment_id)
    .select()
    .single();
  if (error) throw error;
  const t = data as unknown as AlignerTreatment;
  await notifyTeam({
    recipients: [t.primary_doctor_id, t.assigned_designer_id, ...(t.secondary_user_ids ?? [])].filter((id): id is string => !!id),
    title: 'Aligner team updated',
    body: 'You were added or remain on this aligner treatment.',
    link: `/patient/${t.patient_id}?tab=aligners`,
  });
  return t;
}

export async function adjustSchedule(treatment_id: string, new_total: number, new_days: number, reason?: string) {
  const { error } = await supabase.rpc('adjust_aligner_schedule', {
    _treatment_id: treatment_id,
    _new_total: new_total,
    _new_days: new_days,
    _reason: reason ?? null,
  } as never);
  if (error) throw error;
}

/**
 * Manually move a single unconfirmed aligner stage to a new due date.
 * All later unconfirmed stages shift by the same delta (interval preserved).
 * Restricted server-side to admin/doctor/clinical/coordinator.
 */
export async function adjustDueDate(treatment_id: string, aligner_number: number, new_due_date: string, reason: string) {
  const { error } = await supabase.rpc('adjust_aligner_due_date', {
    _treatment_id: treatment_id,
    _aligner_number: aligner_number,
    _new_due_date: new_due_date,
    _reason: reason,
  } as never);
  if (error) throw error;
}

/**
 * Source-state guarded transitions: the expected `from` state is asserted in the
 * WHERE clause, so a repeated or stale call matches zero rows and raises instead
 * of silently clobbering a status another user set in between.
 */
async function transitionTreatment(treatment_id: string, from: string[], to: string) {
  const { data, error } = await supabase
    .from('aligner_treatments')
    .update({ status: to } as never)
    .eq('id', treatment_id)
    .in('status', from)
    .select('id')
    .limit(1);
  if (error) throw error;
  if (!data || data.length === 0) {
    const { STALE_TRANSITION_MESSAGE } = await import('@/lib/guarded-transition');
    throw new Error(STALE_TRANSITION_MESSAGE);
  }
}

export async function pauseTreatment(treatment_id: string) {
  await transitionTreatment(treatment_id, ['active'], 'paused');
}
export async function resumeTreatment(treatment_id: string) {
  await transitionTreatment(treatment_id, ['paused'], 'active');
}
export async function cancelTreatment(treatment_id: string) {
  await transitionTreatment(treatment_id, ['active', 'paused'], 'cancelled');
}

/**
 * Supersede a treatment: end the current one and start a fresh refinement series
 * for the same patient + arch in one transaction. Returns the new treatment id.
 */
export async function supersedeTreatment(opts: {
  old_id: string;
  new_total: number;
  new_days: number;
  new_plan_id?: string | null;
  reason?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('supersede_aligner_treatment', {
    _old_id: opts.old_id,
    _new_total: opts.new_total,
    _new_days: opts.new_days,
    _new_plan_id: opts.new_plan_id ?? null,
    _reason: opts.reason ?? 'refinement',
  } as never);
  if (error) throw error;
  return data as unknown as string;
}

/** Returns the latest non-cancelled plan id for a patient, or null. */
export async function latestPlanForPatient(patient_id: string): Promise<{ id: string; plan_name: string } | null> {
  const { data: phases } = await supabase
    .from('phases').select('id').eq('patient_id', patient_id).eq('is_deleted', false);
  const phaseIds = (phases ?? []).map((p: { id: string }) => p.id);
  if (phaseIds.length === 0) return null;
  const { data } = await supabase
    .from('treatment_plans')
    .select('id, plan_name')
    .in('phase_id', phaseIds)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data ?? null) as { id: string; plan_name: string } | null;
}
