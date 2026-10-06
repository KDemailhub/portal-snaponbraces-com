import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateSendTransactionalEmail, handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import { decideRecipient } from '@/lib/email-recipient-guard.server';

// Signed-in callers only. Administrators may email any address; everyone else
// only addresses tied to records they can see (no open relay).
export const sendTransactionalEmail = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateSendTransactionalEmail(d))
  .handler(async ({ data, context }) => {
    const decision = await decideRecipient(context.supabase as never, context.userId, data.recipientEmail);
    if (!decision.allowed) {
      console.warn('Transactional email refused', { templateName: data.templateName, reason: decision.reason });
      return { success: false, reason: 'recipient_not_allowed' as const };
    }
    return handleSendTransactionalEmail(data);
  });
