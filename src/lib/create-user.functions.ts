import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateCreateUser, handleCreateUser } from '@/lib/create-user.server';

export const createUser = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateCreateUser(d))
  .handler(({ data, context }) => handleCreateUser(data, context));
