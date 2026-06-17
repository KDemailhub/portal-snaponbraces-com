/**
 * Shared React Query hooks for clinical workflow data.
 *
 * One cache, one query per (patientId, dataset) — no matter how many panels
 * mount it. Mutations update the cache directly so saving a finding does not
 * trigger a full refetch.
 *
 * Use these in NEW panels or when refactoring an existing panel. Existing
 * panels that already use local useEffect loaders continue to work; the cache
 * just becomes useful when at least one consumer subscribes.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useEffect } from 'react';
import { usePresetsLive } from '@/hooks/usePresetsLive';

const STALE = 30_000; // 30s — clinical data changes rarely while a tab is open

// ---------- Findings ----------
export const findingsKey = (patientId: string) => ['clinical', 'findings', patientId] as const;

export function useFindings(patientId: string | undefined) {
  return useQuery({
    queryKey: findingsKey(patientId || ''),
    enabled: !!patientId,
    staleTime: STALE,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('clinical_findings')
        .select('id, patient_id, provider_id, tooth_numbers, finding_description, icd10_codes, severity, status, clinical_note_id, preset_tags, created_at, created_by, updated_at')
        .eq('patient_id', patientId!)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });
}

// ---------- Treatment plan options ----------
export const planOptionsKey = (patientId: string) => ['clinical', 'planOptions', patientId] as const;

export function useTreatmentPlanOptions(patientId: string | undefined) {
  return useQuery({
    queryKey: planOptionsKey(patientId || ''),
    enabled: !!patientId,
    staleTime: STALE,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('treatment_plan_options')
        .select('*')
        .eq('patient_id', patientId!)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });
}

// ---------- Procedure records ----------
export const proceduresKey = (patientId: string) => ['clinical', 'procedures', patientId] as const;

export function useProcedures(patientId: string | undefined) {
  return useQuery({
    queryKey: proceduresKey(patientId || ''),
    enabled: !!patientId,
    staleTime: STALE,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('procedure_records')
        .select('id, patient_id, treatment_option_id, procedure_name, procedure_code, tooth_numbers, status, fee, billing_status, start_time, end_time, completed_at, completed_by, notes, created_at')
        .eq('patient_id', patientId!)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });
}

// ---------- Patient consents (counts only) ----------
export const consentsKey = (patientId: string) => ['clinical', 'consents', patientId] as const;

export function useConsents(patientId: string | undefined) {
  return useQuery({
    queryKey: consentsKey(patientId || ''),
    enabled: !!patientId,
    staleTime: STALE,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('patient_consents')
        .select('id, status')
        .eq('patient_id', patientId!)
        .eq('is_deleted', false);
      if (error) throw error;
      return data || [];
    },
  });
}

// ---------- Clinical codes ----------
export const clinicalCodesKey = ['clinical', 'codes', 'icd10'] as const;

export function useClinicalCodes(enabled = true) {
  const qc = useQueryClient();
  const tick = usePresetsLive('presets', 'icd10');
  useEffect(() => {
    if (tick > 0) qc.invalidateQueries({ queryKey: clinicalCodesKey });
  }, [tick, qc]);
  return useQuery({
    queryKey: clinicalCodesKey,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // ICD-10 codes are now sourced from the unified `presets` table
      // (type='icd10'). The legacy `clinical_codes` table is empty and
      // retained only for backwards compatibility — see seed migrations.
      const { data, error } = await supabase
        .from('presets')
        .select('id, code, description, name, mappings')
        .eq('type', 'icd10')
        .eq('active', true)
        .eq('is_deleted', false)
        .order('code');
      if (error) throw error;
      return (data || []).map((p: any) => ({
        id: p.id,
        code: p.code as string,
        description: (p.description ?? p.name ?? '') as string,
        is_common: !!(p.mappings && p.mappings.is_common),
      }));
    },
  });
}

// ---------- Helpers to invalidate after mutations ----------
export function useInvalidateClinical() {
  const qc = useQueryClient();
  return (patientId: string) => {
    qc.invalidateQueries({ queryKey: findingsKey(patientId) });
    qc.invalidateQueries({ queryKey: planOptionsKey(patientId) });
    qc.invalidateQueries({ queryKey: proceduresKey(patientId) });
    qc.invalidateQueries({ queryKey: consentsKey(patientId) });
  };
}
