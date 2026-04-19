/**
 * View Projection — returns the role-appropriate "lens" payload for the
 * Command Center. Each role gets an opinionated set of counts so the
 * Command Center never has to render every module's data at once.
 *
 * GROUNDED: every number is a live Supabase count, never simulated.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { AppRole } from '@/hooks/useRole';

export interface Projection {
  role: AppRole | null;
  pending_findings?: number;
  upcoming_appointments_24h?: number;
  pending_consents?: number;
  active_jobs?: number;
  overdue_jobs?: number;
  open_alerts?: number;
  overdue_invoices?: number;
  drafts?: number;
}

async function fetchProjection(role: AppRole | null): Promise<Projection> {
  const out: Projection = { role };
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // Open alerts visible to this role (RLS already filters)
  const { count: alertCount } = await supabase
    .from('agent_alerts').select('id', { count: 'exact', head: true }).eq('status', 'open');
  out.open_alerts = alertCount ?? 0;

  if (role === 'doctor' || role === 'admin' || role === 'coordinator') {
    const [findings, appts, consents] = await Promise.all([
      supabase.from('clinical_findings').select('id', { count: 'exact', head: true }).eq('status', 'active').eq('is_deleted', false),
      supabase.from('appointments').select('id', { count: 'exact', head: true })
        .gte('appointment_date', today).lte('appointment_date', tomorrow)
        .in('status', ['scheduled', 'confirmed']).eq('is_deleted', false),
      supabase.from('patient_consents').select('id', { count: 'exact', head: true }).eq('status', 'draft').eq('is_deleted', false),
    ]);
    out.pending_findings = findings.count ?? 0;
    out.upcoming_appointments_24h = appts.count ?? 0;
    out.pending_consents = consents.count ?? 0;
  }

  if (role === 'production' || role === 'designer' || role === 'admin' || role === 'coordinator' || role === 'dispatch') {
    const [active, overdue] = await Promise.all([
      supabase.from('production_jobs').select('id', { count: 'exact', head: true }).neq('status', 'completed').eq('is_deleted', false),
      supabase.from('production_jobs').select('id', { count: 'exact', head: true })
        .lt('expected_ship_date', today).neq('status', 'completed').eq('is_deleted', false),
    ]);
    out.active_jobs = active.count ?? 0;
    out.overdue_jobs = overdue.count ?? 0;
  }

  if (role === 'accounts' || role === 'admin') {
    const [overdueInv, drafts] = await Promise.all([
      supabase.from('invoices').select('id', { count: 'exact', head: true })
        .lt('due_date', today).gt('balance_due', 0).neq('status', 'paid').eq('is_deleted', false),
      supabase.from('invoices').select('id', { count: 'exact', head: true })
        .eq('status', 'draft').eq('is_deleted', false),
    ]);
    out.overdue_invoices = overdueInv.count ?? 0;
    out.drafts = drafts.count ?? 0;
  }

  return out;
}

export function useViewProjection(role: AppRole | null) {
  return useQuery({
    queryKey: ['view-projection', role],
    queryFn: () => fetchProjection(role),
    enabled: !!role,
    staleTime: 60_000,
  });
}
