import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

/** Manual pulse-monitor run for admins. Cron uses the public task route. */
export const runAgentPulseMonitor = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', context.userId)
      .eq('role', 'admin')
      .maybeSingle();
    if (!role) throw new Error('Admin only');
    const { handleAgentPulseMonitor } = await import('@/lib/agent-pulse-monitor.server');
    const result = await handleAgentPulseMonitor();
    return result as unknown as Record<string, JsonValue>;
  });