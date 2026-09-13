import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/**
 * Where a person is signed in.
 *
 * Two sessions at once are allowed, so the replacement for the old lock is
 * visibility: an administrator can see that one account is in use from several
 * places, and a person can see their own devices and end the others.
 *
 * ONE definition of "a device that counts": a row whose expiry is still in the
 * future. It is the same rule the notice uses, applied in the database here so
 * the count on a person's page can never disagree with the notice.
 */
export type DeviceRow = {
  session_id: string;
  user_agent: string | null;
  last_seen_at: string | null;
  expires_at: string;
};

/** The caller's own devices. RLS already limits the read to themselves. */
export const listMyDevices = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from('active_sessions')
      .select('session_id, user_agent, last_seen_at, expires_at')
      .eq('user_id', context.userId)
      .gt('expires_at', new Date().toISOString())
      .order('last_seen_at', { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return { devices: (data ?? []) as DeviceRow[] };
  });

/**
 * How many live devices another person has. Admins only — session rows are not
 * readable across accounts by design, so this is verified here and read with
 * elevated rights afterwards, never before.
 */
export const countUserDevices = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string }) => {
    if (!input?.userId || typeof input.userId !== 'string') throw new Error('userId required');
    return { userId: input.userId };
  })
  .handler(async ({ data, context }) => {
    if (data.userId === context.userId) {
      const { data: own, error: ownError } = await context.supabase
        .from('active_sessions')
        .select('session_id')
        .eq('user_id', context.userId)
        .gt('expires_at', new Date().toISOString());
      if (ownError) throw new Error(ownError.message);
      return { devices: own?.length ?? 0 };
    }

    const { data: isAdmin, error: roleError } = await context.supabase.rpc('has_role', {
      _user_id: context.userId,
      _role: 'admin',
    });
    if (roleError) throw new Error(roleError.message);
    if (!isAdmin) throw new Error('Not allowed');

    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: rows, error } = await supabaseAdmin
      .from('active_sessions')
      .select('session_id')
      .eq('user_id', data.userId)
      .gt('expires_at', new Date().toISOString());
    if (error) throw new Error(error.message);
    return { devices: rows?.length ?? 0 };
  });
