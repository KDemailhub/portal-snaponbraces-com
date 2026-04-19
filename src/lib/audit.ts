import { supabase } from '@/integrations/supabase/client';
import { sendNotification } from '@/lib/notifications';

export async function logAction(params: {
  action: string;
  target_type: string;
  target_id: string;
  target_name: string;
  user_id: string;
  user_name: string;
  details: string;
  old_value?: string | number | boolean | null;
  new_value?: string | number | boolean | null;
  severity?: 'normal' | 'critical';
  // Bimodal Agentic — M1: trace whether action came from a user or an autonomous agent.
  actor_type?: 'user' | 'agent';
  agent_run_id?: string | null;
}) {
  const severity = params.severity || 'normal';
  const actorType = params.actor_type || 'user';
  try {
    await supabase.from('audit_logs').insert({
      action: params.action,
      target_type: params.target_type,
      target_id: params.target_id,
      target_name: params.target_name,
      user_id: params.user_id,
      user_name: params.user_name,
      details: params.details,
      old_value: params.old_value != null ? String(params.old_value) : null,
      new_value: params.new_value != null ? String(params.new_value) : null,
      severity,
      actor_type: actorType,
      agent_run_id: params.agent_run_id ?? null,
    } as any);

    // Auto-notify all admins for critical events
    if (severity === 'critical') {
      try {
        const { data: adminRoles } = await supabase
          .from('user_roles')
          .select('user_id')
          .eq('role', 'admin');

        if (adminRoles) {
          for (const admin of adminRoles) {
            if (admin.user_id === params.user_id) continue; // Skip the actor
            await sendNotification({
              userId: admin.user_id,
              eventType: 'critical_event',
              placeholders: {
                action: params.action,
                user_name: params.user_name,
                target_type: params.target_type,
                target_name: params.target_name,
                details: params.details,
              },
              link: `/audit-logs`,
            });
          }
        }
      } catch {
        console.warn('Failed to send critical event notification');
      }
    }
  } catch (error) {
    console.error('Error logging action:', error);
  }
}
