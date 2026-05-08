import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * Single consolidated realtime channel for one patient.
 * Invalidates only the affected react-query keys instead of refetching everything.
 */
export function useRealtimePatient(patientId: string | undefined | null) {
  const qc = useQueryClient();
  const debounceRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});

  useEffect(() => {
    if (!patientId) return;

    const invalidate = (key: string) => {
      if (debounceRef.current[key]) clearTimeout(debounceRef.current[key]!);
      debounceRef.current[key] = setTimeout(() => {
        qc.invalidateQueries({ queryKey: ['patient', patientId, key] });
      }, 400);
    };

    const channel = supabase
      .channel(`patient-${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'phases', filter: `patient_id=eq.${patientId}` }, () => invalidate('phases'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clinical_findings', filter: `patient_id=eq.${patientId}` }, () => invalidate('findings'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clinical_notes', filter: `patient_id=eq.${patientId}` }, () => invalidate('notes'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'procedure_records', filter: `patient_id=eq.${patientId}` }, () => invalidate('procedures'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices', filter: `patient_id=eq.${patientId}` }, () => invalidate('invoices'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'production_jobs', filter: `patient_id=eq.${patientId}` }, () => invalidate('jobs'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `patient_id=eq.${patientId}` }, () => invalidate('appointments'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: `patient_id=eq.${patientId}` }, () => invalidate('tasks'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_notes', filter: `patient_id=eq.${patientId}` }, () => invalidate('patient_notes'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shipments', filter: `patient_id=eq.${patientId}` }, () => invalidate('shipments'))
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      Object.values(debounceRef.current).forEach((t) => t && clearTimeout(t));
      debounceRef.current = {};
    };
  }, [patientId, qc]);
}
