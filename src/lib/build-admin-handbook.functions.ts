import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { handleBuildAdminHandbook } from '@/lib/build-admin-handbook.server';

export const buildAdminHandbook = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleBuildAdminHandbook(undefined, context));
