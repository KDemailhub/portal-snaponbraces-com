/**
 * Offline warm-up FETCHERS — the single definition of each cached payload.
 *
 * Every allow-listed offline surface builds its snapshot payload HERE, and the
 * screen that owns the surface calls the same function. That is the whole
 * point: the warm-up (src/lib/offline-warmup.ts) and the visit-driven save can
 * never diverge, because there is only one query block per surface.
 *
 * These functions only READ. Persisting is the caller's job, always through
 * saveSnapshot() so caps, byte limits and the access fingerprint apply.
 *
 * Scope rules honoured here (same as the screens):
 *  - patients are filtered through the caller's canAccessPatient — the cache
 *    must contain exactly what the screen would show, no more.
 *  - archived projects never produce a payload (fetchProjectDetailPayload
 *    returns null), matching PatientDetail's evict-on-archive behaviour.
 *  - money documents (invoices, receipts, estimates, expenses) are never
 *    fetched here. They are not allow-listed.
 */
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { ensureBlankIPRSections } from '@/lib/plan-section-normalization';

/* ------------------------------------------------------------------ *
 * inbox
 * ------------------------------------------------------------------ */

export type InboxSource =
  | 'journey_step'
  | 'task'
  | 'delegation'
  | 'agent_alert'
  | 'overdue_invoice'
  | 'overdue_aligner'
  | 'appointment_change_request'
  | 'booking_request';

/** Which side of a hand-over this row is: work given to me, or work I gave out. */
export type InboxDirection = 'assigned' | 'delegated_by_me';

export interface InboxItem {
  source: InboxSource;
  ref_id: string;
  patient_id: string | null;
  title: string;
  detail: string | null;
  due_at: string | null;
  severity: 'info' | 'warning' | 'critical';
  link: string;
  created_at: string;
  mine_as: InboxDirection;
}

/** The caller's own inbox via the SECURITY DEFINER RPC (RLS-scoped server-side). */
export async function fetchInboxPayload(limit = 100): Promise<InboxItem[]> {
  const { data, error } = await supabase.rpc('get_my_inbox', { _limit: limit });
  if (error) throw error;
  return (data ?? []) as InboxItem[];
}

/* ------------------------------------------------------------------ *
 * projects-list
 * ------------------------------------------------------------------ */

export interface ProjectsListPayload {
  patients: any[];
  phases: any[];
  plans: any[];
}

/**
 * The caller's visible project list with its phases and plans. The patients
 * query is RLS-scoped and then filtered through the same client-side
 * canAccessPatient the Dashboard uses, so the cached set is identical to the
 * rendered set. Throws only when the patients read fails — phase/plan reads
 * degrade to empty arrays, matching the screen's tolerance.
 */
export async function fetchProjectsListPayload(opts: {
  isAdmin: boolean;
  canAccessPatient: (p: any) => boolean;
}): Promise<ProjectsListPayload> {
  const { data: patientData, error } = await supabase
    .from('patients')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw error;

  const scopedPatients = opts.isAdmin
    ? (patientData || [])
    : (patientData || []).filter((p) => opts.canAccessPatient(p));

  let phases: any[] = [];
  let plans: any[] = [];
  if (scopedPatients.length > 0) {
    const patientIds = scopedPatients.map((p) => p.id);
    const { data: phaseData } = await supabase
      .from('phases')
      .select('*')
      .in('patient_id', patientIds)
      .eq('is_deleted', false)
      .order('phase_order')
      .limit(2000);
    phases = (phaseData || []) as any[];

    if (phases.length > 0) {
      const phaseIds = phases.map((ph) => ph.id);
      const { data: planData } = await supabase
        .from('treatment_plans')
        .select('*')
        .in('phase_id', phaseIds)
        .eq('is_deleted', false)
        .order('sort_order')
        .limit(2000);
      plans = (planData || []) as any[];
    }
  }
  return { patients: scopedPatients, phases, plans };
}

/* ------------------------------------------------------------------ *
 * appointments-week
 * ------------------------------------------------------------------ */

export interface AppointmentsRangePayload {
  appointments: any[];
  patients: { id: string; patient_name: string }[];
  profiles: Record<string, string>;
  doctors: { user_id: string; display_name: string }[];
}

/**
 * Appointments in [start, end] plus the lookup data the calendar needs to
 * render them. Used by AppointmentCalendar for every view mode; the warm-up
 * calls it with whole-week ranges. Throws when the appointments read fails.
 */
export async function fetchAppointmentsRangePayload(start: Date, end: Date): Promise<AppointmentsRangePayload> {
  const [apptRes, ptsRes, profsRes, doctorRolesRes] = await Promise.all([
    supabase.from('appointments').select('*')
      .gte('appointment_date', format(start, 'yyyy-MM-dd'))
      .lte('appointment_date', format(end, 'yyyy-MM-dd'))
      .eq('is_deleted', false)
      .limit(1000).order('start_time'),
    supabase.from('patients').select('id, patient_name').order('patient_name'),
    supabase.from('profiles_public').select('user_id, display_name'),
    supabase.from('user_roles').select('user_id').in('role', ['doctor', 'admin']),
  ]);
  if (apptRes.error) throw apptRes.error;

  const profiles: Record<string, string> = {};
  profsRes.data?.forEach((p) => { if (p.user_id) profiles[p.user_id] = p.display_name || 'Unknown'; });
  const doctorUserIds = [...new Set((doctorRolesRes.data || []).map((r) => r.user_id))];
  const doctors = doctorUserIds.map((uid) => ({ user_id: uid, display_name: profiles[uid] || 'Unknown' }));

  return {
    appointments: apptRes.data || [],
    patients: ptsRes.data || [],
    profiles,
    doctors,
  };
}

/* ------------------------------------------------------------------ *
 * project-detail
 * ------------------------------------------------------------------ */

export interface ProjectClinicalBundle {
  phases: any[];
  plans: any[];
  sections: any[];
  remarks: any[];
  tasks: any[];
  /** Raw join rows — screens derive section labels and media assets from these. */
  planRows: any[];
}

/**
 * The clinical bundle behind a project snapshot: phases, plans, sections
 * (with blank IPR sections normalised in, exactly as the screen renders
 * them), remarks and tasks. Money documents are deliberately absent.
 */
export async function fetchProjectClinicalBundle(patientId: string): Promise<ProjectClinicalBundle> {
  const [
    { data: phaseData },
    { data: taskData },
    { data: planJoinData },
  ] = await Promise.all([
    supabase.from('phases').select('id, phase_name, phase_order, status, share_token, patient_id, created_at').eq('patient_id', patientId).eq('is_deleted', false).order('phase_order'),
    supabase.from('tasks').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }).limit(1000),
    // Single nested query: plans → sections + remarks, scoped via inner phase join.
    supabase.from('treatment_plans')
      .select('*, phases!inner(patient_id), plan_sections(*), plan_remarks(*)')
      .eq('phases.patient_id', patientId)
      .eq('is_deleted', false)
      .order('sort_order'),
  ]);

  const planRows = (planJoinData || []) as any[];
  const plans = planRows.map(({ phases: _ph, plan_sections, plan_remarks, ...plan }) => plan);
  const sections = ensureBlankIPRSections(planRows.flatMap((p) => (p.plan_sections || []) as any[]))
    .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const remarks = planRows.flatMap((p) => (p.plan_remarks || []) as any[])
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return { phases: phaseData || [], plans, sections, remarks, tasks: taskData || [], planRows };
}

export interface ProjectDetailPayload {
  patient: any;
  phases: any[];
  plans: any[];
  sections: any[];
  remarks: any[];
  tasks: any[];
}

/**
 * Full project-detail snapshot payload. Returns null when the project is gone
 * or archived — the caller must then EVICT any existing snapshot, matching the
 * screen's rule that an archived project never keeps an offline copy.
 */
export async function fetchProjectDetailPayload(patientId: string): Promise<ProjectDetailPayload | null> {
  const { data: p, error } = await supabase.from('patients').select('*').eq('id', patientId).maybeSingle();
  if (error) throw error;
  if (!p || p.archived_at) return null;
  const bundle = await fetchProjectClinicalBundle(patientId);
  return {
    patient: p,
    phases: bundle.phases,
    plans: bundle.plans,
    sections: bundle.sections,
    remarks: bundle.remarks,
    tasks: bundle.tasks,
  };
}
