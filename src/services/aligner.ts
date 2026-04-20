/**
 * Aligner service — thin client over Supabase for aligner treatments.
 * - Creates a treatment + pre-populates the entire `aligner_changes` series.
 * - Reschedules future due dates via the SQL function `reschedule_aligner_series`.
 * - All writes go through RLS; only clinical/admin roles with patient access.
 */
import { supabase } from '@/integrations/supabase/client';

export type Arch = 'upper' | 'lower' | 'both';

export interface CreateTreatmentInput {
  patient_id: string;
  plan_id?: string | null;
  arch: Arch;
  total_aligners: number;
  days_per_aligner: number;
  start_date: string; // ISO date
  source?: 'manual' | 'plan_feasibility' | 'voice';
  notes?: string;
}

export interface AlignerTreatment {
  id: string;
  patient_id: string;
  arch: Arch;
  total_aligners: number;
  current_aligner_number: number;
  start_date: string;
  days_per_aligner: number;
  status: 'active' | 'paused' | 'completed' | 'cancelled';
  source: string;
  plan_id: string | null;
  notes: string | null;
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
    })
    .select()
    .single();
  if (error) throw error;

  const rows = Array.from({ length: input.total_aligners }, (_, i) => ({
    treatment_id: t.id,
    aligner_number: i + 1,
    due_date: addDaysISO(input.start_date, i * input.days_per_aligner),
  }));
  const { error: cErr } = await supabase.from('aligner_changes').insert(rows);
  if (cErr) throw cErr;

  return t as AlignerTreatment;
}

export async function listActiveTreatments(patient_id: string) {
  const { data, error } = await supabase
    .from('aligner_treatments')
    .select('*')
    .eq('patient_id', patient_id)
    .eq('status', 'active')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as AlignerTreatment[];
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
  });
  if (error) throw error;
}
