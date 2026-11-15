import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import {
  validateDirectMessageEmail,
  handleSendDirectMessageEmails,
} from '@/lib/direct-message-email.server';

/**
 * Emails a just-sent message to its recipients (logins, registered-but-never
 * signed-in people, and records such as vendors/clinics with only an address).
 */
export const sendDirectMessageEmails = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateDirectMessageEmail(d))
  .handler(async ({ data, context }) => {
    // The privileged sender may act only on a message the caller can read under RLS.
    const { data: visible, error } = await context.supabase
      .from('communications')
      .select('id')
      .eq('id', data.communicationId)
      .maybeSingle();
    if (error || !visible) throw new Error('You do not have access to this message.');
    return handleSendDirectMessageEmails(data);
  });
