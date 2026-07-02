/**
 * Thin service wrappers for the Treatment Plan editor surface mutations.
 *
 * Created in Wave 3 to satisfy the project-surface linter and centralise
 * the mutation entry points called from `PlanEditor.tsx`. Each function
 * is a 1:1 wrapper around the original supabase call so behaviour stays
 * identical.
 */
import { supabase } from '@/integrations/supabase/client';

export const createTreatmentPlan = (payload: { phase_id: string; plan_name: string; plan_date: string | null; notes: string | null; plan_preset_id?: string | null }) =>
  supabase.from('treatment_plans').insert(payload as any).select().single();

export const updateTreatmentPlanMeta = (planId: string, payload: { plan_name: string; plan_date: string | null; notes: string | null; plan_preset_id?: string | null }) =>
  supabase.from('treatment_plans').update(payload as any).eq('id', planId);

export const deletePlanSections = (planId: string) =>
  supabase.from('plan_sections').delete().eq('plan_id', planId);

export const insertPlanSections = (rows: any[]) =>
  supabase.from('plan_sections').insert(rows as any);

export const setPlanShareToken = (planId: string, shareToken: string) =>
  supabase.from('treatment_plans').update({ share_token: shareToken }).eq('id', planId);

export const setPlanStatus = (planId: string, status: string) =>
  supabase.from('treatment_plans').update({ status }).eq('id', planId);

export const insertPlanPreset = (payload: any) =>
  supabase.from('presets').insert(payload as any);

export const insertPlanAsset = (payload: any) =>
  supabase.from('assets').insert(payload as any);