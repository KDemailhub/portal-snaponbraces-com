import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/**
 * Really sign out every OTHER login of the caller's account.
 *
 * The old dialog offered "sign out the other device" but only rewrote a row in
 * our own table — the other browser kept a valid token and carried on. This
 * revokes the other sessions at the auth server, verified server-side against
 * the caller's own bearer token, so nobody can end anyone else's sessions.
 * The calling device keeps working.
 */
export const signOutOtherDevices = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { error } = await context.supabase.auth.signOut({ scope: 'others' });
    if (error) throw new Error(error.message);

    // Their device rows are no longer meaningful; drop everything but nothing —
    // the caller's own row is refreshed by its heartbeat immediately after.
    const { error: cleanupError } = await context.supabase
      .from('active_sessions')
      .delete()
      .eq('user_id', context.userId);
    if (cleanupError) throw new Error(cleanupError.message);

    return { signedOutOthers: true as const };
  });
