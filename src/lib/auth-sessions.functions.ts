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
 *
 * `keepSessionId` is the CALLING device's own id, so its record survives the
 * cleanup. Without it we deleted our own row too and depended on the next
 * heartbeat to put it back — a window in which this device looked absent.
 */
export const signOutOtherDevices = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { keepSessionId?: string } | undefined) => ({
    keepSessionId:
      typeof input?.keepSessionId === 'string' && input.keepSessionId.length > 0
        ? input.keepSessionId
        : null,
  }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.auth.signOut({ scope: 'others' });
    if (error) throw new Error(error.message);

    // Other devices' records are meaningless now that their logins are gone.
    let query = context.supabase.from('active_sessions').delete().eq('user_id', context.userId);
    if (data.keepSessionId) query = query.neq('session_id', data.keepSessionId);
    const { error: cleanupError } = await query;
    if (cleanupError) throw new Error(cleanupError.message);

    return { signedOutOthers: true as const };
  });
