import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateCleanupLegacyDummyUsers, handleCleanupLegacyDummyUsers } from '@/lib/cleanup-legacy-dummy-users.server';

export const cleanupLegacyDummyUsers = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateCleanupLegacyDummyUsers(d))
  .handler(({ data, context }) => handleCleanupLegacyDummyUsers(data, context));
