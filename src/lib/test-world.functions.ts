import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/** Seed or remove the labelled TEST WORLD sandbox dataset. Platform admin only. */
export const runTestWorld = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { action: 'seed' | 'remove' }) => {
    if (d?.action !== 'seed' && d?.action !== 'remove') throw new Error('action must be seed or remove');
    return d;
  })
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
    if (!isAdmin) throw new Error('Forbidden — platform admin only');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { seedTestWorld, removeTestWorld } = await import('@/lib/test-world.server');
    const result = data.action === 'seed'
      ? await seedTestWorld(supabaseAdmin, context.userId)
      : await removeTestWorld(supabaseAdmin);
    return JSON.parse(JSON.stringify(result)) as { ok: boolean };
  });
