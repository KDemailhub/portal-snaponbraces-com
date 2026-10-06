import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateSendTransactionalEmail, handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';

// Signed-in callers only: an open endpoint would let anyone on the internet send
// branded mail from the workspace sender to any address.
export const sendTransactionalEmail = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateSendTransactionalEmail(d))
  .handler(({ data }) => handleSendTransactionalEmail(data));
