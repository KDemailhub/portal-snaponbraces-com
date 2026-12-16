import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';

const input = z.object({
  communicationId: z.string().uuid(),
  /** People already receiving a separate Mention alert must not get two copies. */
  skipUserIds: z.array(z.string().uuid()).max(200).optional(),
});

export const notifyCommunicationActivity = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => input.parse(value))
  .handler(async ({ data, context }) => {
    // Privileged fan-out is allowed only after the caller's own access proves
    // that they can read this exact message. No project or recipient ids are
    // accepted from the browser.
    const { data: visible, error } = await context.supabase
      .from('communications')
      .select('id, case_id')
      .eq('id', data.communicationId)
      .maybeSingle();
    if (error || !visible) throw new Error('You do not have access to this message.');
    if (visible.case_id) {
      const [{ data: isAdmin }, { data: canAccess }] = await Promise.all([
        context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' }),
        context.supabase.rpc('can_access_patient', { _user_id: context.userId, _patient_id: visible.case_id }),
      ]);
      if (isAdmin !== true && canAccess !== true) throw new Error('You do not have access to this project.');
    }
    const { handleCommunicationActivityNotification } = await import('./communication-activity.server');
    return handleCommunicationActivityNotification(data);
  });
