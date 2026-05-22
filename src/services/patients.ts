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

export const createPatient = (payload: Record<string, any>) =>
  supabase.from('patients').insert(payload).select().single();

export const updatePatient = (id: string, payload: Record<string, any>) =>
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

export const insertPlanRemark = (payload: { plan_id: string; user_id: string; remark_text: string }) =>
  supabase.from('plan_remarks').insert(payload).select().single();

export const insertCommunication = (payload: Record<string, any>) =>
  supabase.from('communications').insert(payload);

export const updateAllAssetsViewableForCase = (caseId: string, is_viewable: boolean) =>
  supabase.from('assets').update({ is_viewable }).eq('case_id', caseId);

export const updateAllAssetsDownloadableForCase = (caseId: string, is_downloadable: boolean) =>
  supabase.from('assets').update({ is_downloadable }).eq('case_id', caseId);

export const updateAssetViewable = (assetId: string, is_viewable: boolean) =>
  supabase.from('assets').update({ is_viewable }).eq('id', assetId);

export const updateAssetDownloadable = (assetId: string, is_downloadable: boolean) =>
  supabase.from('assets').update({ is_downloadable }).eq('id', assetId);

export const insertTask = (payload: Record<string, any>) =>
  supabase.from('tasks').insert(payload).select().single();

export const updateTaskStatus = (taskId: string, status: string) =>
  supabase.from('tasks').update({ status }).eq('id', taskId);

export const deleteTask = (taskId: string) =>
  supabase.from('tasks').delete().eq('id', taskId);

export const insertAppointment = (payload: Record<string, any>) =>
  supabase.from('appointments').insert(payload);

export const updateAppointmentStatus = (apptId: string, status: string) =>
  supabase.from('appointments').update({ status }).eq('id', apptId);