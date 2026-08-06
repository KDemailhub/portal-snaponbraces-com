import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateManageUser, handleManageUser } from '@/lib/manage-user.server';

export const manageUser = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateManageUser(d))
  .handler(({ data, context }) => handleManageUser(data, context));
