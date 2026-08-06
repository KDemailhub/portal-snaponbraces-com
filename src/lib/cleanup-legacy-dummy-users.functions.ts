import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateCleanupLegacyDummyUsers, handleCleanupLegacyDummyUsers } from '@/lib/cleanup-legacy-dummy-users.server';

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export const cleanupLegacyDummyUsers = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateCleanupLegacyDummyUsers(d))
  .handler(async ({ data, context }) => {
    const result = await handleCleanupLegacyDummyUsers(data, context);
    return { ...result, users: result.users as unknown as JsonValue[] };
  });
