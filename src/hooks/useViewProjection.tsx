/**
 * View Projection — single-RPC aggregator for the Command Hub.
 * Reduces the dashboard fan-out from up to 8 round-trips to ONE call.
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
  // Single round-trip — server aggregates respecting RLS (SECURITY INVOKER).
  const { data, error } = await supabase.rpc('dashboard_counts');
  if (error) {
    // Soft-fail so the hub still renders.
    return { role };
  }
  const d = (data ?? {}) as Record<string, number>;
  const out: Projection = {
    role,
    open_alerts: d.open_alerts ?? 0,
  };

  if (role === 'doctor' || role === 'admin' || role === 'coordinator') {
    out.pending_findings = d.pending_findings ?? 0;
    out.upcoming_appointments_24h = d.upcoming_appointments_24h ?? 0;
    out.pending_consents = d.pending_consents ?? 0;
  }
  if (role === 'production' || role === 'designer' || role === 'admin' || role === 'coordinator' || role === 'dispatch') {
    out.active_jobs = d.active_jobs ?? 0;
    out.overdue_jobs = d.overdue_jobs ?? 0;
  }
  if (role === 'accounts' || role === 'admin') {
    out.overdue_invoices = d.overdue_invoices ?? 0;
    out.drafts = d.draft_invoices ?? 0;
  }
  return out;
}

export function useViewProjection(role: AppRole | null) {
  return useQuery({
    queryKey: ['view-projection', role],
    queryFn: () => fetchProjection(role),
    enabled: !!role,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });
}
