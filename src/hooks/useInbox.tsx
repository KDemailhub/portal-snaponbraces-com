/**
 * useInbox — unified next-actions feed across journey_steps, tasks,
 * agent_alerts, overdue invoices, and overdue aligner stages.
 * Backed by the SECURITY DEFINER RPC `get_my_inbox()` which respects
 * each user's RLS scope.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export type InboxSource =
  | 'journey_step'
  | 'task'
  | 'agent_alert'
  | 'overdue_invoice'
  | 'overdue_aligner'
  | 'appointment_change_request'
  | 'booking_request';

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
}

export function useInbox(limit = 100) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['inbox', user?.id, limit],
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<InboxItem[]> => {
      const { data, error } = await supabase.rpc('get_my_inbox', { _limit: limit });
      if (error) throw error;
      return (data ?? []) as InboxItem[];
    },
  });
}
