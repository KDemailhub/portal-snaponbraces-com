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
  my_active_jobs?: number;
  my_design_queue?: number;
  ready_to_ship?: number;
  open_alerts?: number;
  overdue_invoices?: number;
  drafts?: number;
  monthly_revenue?: number;
  open_booking_requests?: number;
  inbox_items?: number;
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
    inbox_items: d.inbox_items ?? 0,
  };

  if (role === 'doctor' || role === 'admin' || role === 'coordinator') {
    out.pending_findings = d.pending_findings ?? 0;
    out.upcoming_appointments_24h = d.upcoming_appointments_24h ?? 0;
    out.pending_consents = d.pending_consents ?? 0;
  }
  if (role === 'production' || role === 'designer' || role === 'admin' || role === 'coordinator' || role === 'dispatch') {
    out.active_jobs = d.active_jobs ?? 0;
    out.overdue_jobs = d.overdue_jobs ?? 0;
    out.my_active_jobs = d.my_active_jobs ?? 0;
  }
  if (role === 'designer' || role === 'admin') {
    out.my_design_queue = d.my_design_queue ?? 0;
  }
  if (role === 'dispatch' || role === 'admin' || role === 'production') {
    out.ready_to_ship = d.ready_to_ship ?? 0;
  }
  if (role === 'accounts' || role === 'admin') {
    out.overdue_invoices = d.overdue_invoices ?? 0;
    out.drafts = d.draft_invoices ?? 0;
    out.monthly_revenue = d.monthly_revenue ?? 0;
  }
  if (role === 'coordinator' || role === 'customer_agent' || role === 'admin' || role === 'receptionist') {
    out.open_booking_requests = d.open_booking_requests ?? 0;
    out.upcoming_appointments_24h = d.upcoming_appointments_24h ?? out.upcoming_appointments_24h;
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
