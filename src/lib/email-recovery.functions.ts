import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';

export const listEmailRecovery = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ page: z.number().int().min(0).max(100000).default(0) }).parse(v))
  .handler(async ({ data, context }) => {
    const { requireEmailAdmin, listRecovery } = await import('./email-recovery.server');
    await requireEmailAdmin(context.supabase, context.userId);
    return listRecovery(data.page);
  });
export const actOnEmailRecovery = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(50), action: z.enum(['resend', 'dismiss']) }).parse(v))
  .handler(async ({ data, context }) => {
    const { requireEmailAdmin, actOnRecovery } = await import('./email-recovery.server');
    await requireEmailAdmin(context.supabase, context.userId);
    return actOnRecovery(data.ids, data.action, context.userId);
  });
export const getMessageEmailStatus = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    const { data: message, error } = await context.supabase.from('communications')
      .select('id, sender_id').eq('id', data.id).maybeSingle();
    if (error || !message || message.sender_id !== context.userId) throw new Error('You can only check your own accessible messages.');
    const { messageEmailStatus } = await import('./email-recovery.server');
    return messageEmailStatus(data.id);
  });
