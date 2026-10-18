import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { handleSeedTestWorld } from '@/lib/seed-test-world.server';

export const seedTestWorld = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleSeedTestWorld(undefined, context as any));
