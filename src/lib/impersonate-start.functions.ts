import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateImpersonateStart, handleImpersonateStart } from '@/lib/impersonate-start.server';

export const impersonateStart = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateImpersonateStart(d))
  .handler(({ data, context }) => handleImpersonateStart(data, context));
