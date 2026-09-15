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
  .handler(({ data }) => handleSendDirectMessageEmails(data));
