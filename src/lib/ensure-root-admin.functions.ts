import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { handleEnsureRootAdmin } from '@/lib/ensure-root-admin.server';

export const ensureRootAdmin = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleEnsureRootAdmin(undefined, context));
