import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { handleSeedDemoUsers } from '@/lib/seed-demo-users.server';

export const seedDemoUsers = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleSeedDemoUsers(undefined, context));
