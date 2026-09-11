import { supabase } from '@/integrations/supabase/client';
import { sendNotification } from '@/lib/notifications';
import { getViewAsSession } from '@/lib/impersonation-session';
import { deviceSessionId } from '@/lib/device-session';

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

  // View-as: the acting identity is ALWAYS the real admin; the borrowed identity
  // is recorded alongside it. Never let a caller's `user_id` (which may be the
  // effective/impersonated id) be logged as the sole actor.
  const viewAs = getViewAsSession();
  const actorId = viewAs ? viewAs.adminUserId : params.user_id;
  const actorName = viewAs ? `${params.user_name} acting as ${viewAs.targetName}` : params.user_name;
  const details = viewAs
    ? `[acting as ${viewAs.targetName}] ${params.details}`
    : params.details;
  try {
    await supabase.from('audit_logs').insert({
      action: params.action,
      target_type: params.target_type,
      target_id: params.target_id,
      target_name: params.target_name,
      user_id: actorId,
      user_name: actorName,
      details,
      impersonated_user_id: viewAs ? viewAs.targetUserId : null,
      impersonation_session_id: viewAs ? viewAs.sessionId : null,
      // Which DEVICE acted. Concurrent devices are allowed, so "who" is no
      // longer enough to reconstruct a sensitive action. Non-secret id only.
      device_session_id: deviceSessionId() || null,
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
