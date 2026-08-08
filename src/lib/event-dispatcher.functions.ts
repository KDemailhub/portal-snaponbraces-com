import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/**
 * Manual dispatcher run (Admin → Automation panel). Cron uses the
 * /api/public/tasks/event-dispatcher route instead.
 */
export const runEventDispatcher = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', context.userId)
      .eq('role', 'admin')
      .maybeSingle();
    if (!role) throw new Error('Admin only');
    const { handleEventDispatcher } = await import('@/lib/event-dispatcher.server');
    return await handleEventDispatcher();
  });