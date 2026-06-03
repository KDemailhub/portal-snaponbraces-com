/**
 * useProactiveNudge — surfaces the top open agent_alert for the current user/role.
 * Drives the "glow" decoration on context chips and the "explain why" tooltip.
 * Subscribes to realtime updates from the pulse-monitor cron.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface Nudge {
  id: string;
  alert_type: string;
  severity: 'info' | 'warning' | 'critical';
  summary: string;
  ref_table?: string | null;
  ref_id?: string | null;
}

/** Map alert_type → chip key so we can glow the right chip. */
const ALERT_TO_CHIP: Record<string, string> = {
  invoice_overdue:       'view_full',
  appointment_upcoming:  'check_schedule',
  production_delay:      'update_job_status',
  inventory_low:         'asset_check',
  capacity_overload:     'capacity_view',
};

export function useProactiveNudge(roleScope?: string): { nudge: Nudge | null; chipKey: string | null; dismiss: () => Promise<void> } {
  const [nudge, setNudge] = useState<Nudge | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchTop = async () => {
      const { data: u } = await supabase.auth.getUser();
      const uid = u?.user?.id ?? null;
      let q = supabase
        .from('agent_alerts')
        .select('id, alert_type, severity, summary, ref_table, ref_id, role_scope, assignee_user_id')
        .eq('status', 'open')
        .order('severity', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1);
      // Prefer alerts targeted at this user; fall back to role-scoped or unscoped.
      if (uid && roleScope) {
        q = q.or(`assignee_user_id.eq.${uid},and(assignee_user_id.is.null,or(role_scope.is.null,role_scope.eq.${roleScope}))`);
      } else if (uid) {
        q = q.or(`assignee_user_id.eq.${uid},assignee_user_id.is.null`);
      } else if (roleScope) {
        q = q.or(`role_scope.is.null,role_scope.eq.${roleScope}`);
      }
      const { data } = await q;
      if (!cancelled) setNudge((data?.[0] as Nudge) ?? null);
    };

    fetchTop();

    // Unique channel name per hook instance — Supabase dedupes by name and
    // would otherwise silently drop the second subscriber if mounted twice.
    const channelName = `agent_alerts_nudge_${Math.random().toString(36).slice(2, 10)}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_alerts' }, () => fetchTop())
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [roleScope]);

  const dismiss = async () => {
    if (!nudge) return;
    await supabase.from('agent_alerts').update({ status: 'resolved', acknowledged_at: new Date().toISOString() }).eq('id', nudge.id);
    setNudge(null);
  };

  const chipKey = nudge ? ALERT_TO_CHIP[nudge.alert_type] ?? null : null;
  return { nudge, chipKey, dismiss };
}
