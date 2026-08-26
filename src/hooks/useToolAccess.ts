/**
 * useToolAccess — one definition of "may this login use this tool".
 *
 * The answer comes from the existing `can_use_tool(_user_id, _tool_slug)`
 * function, so a native module (Ceph-VTO) is limited by exactly the same
 * assignments, Circle resources and role grants as an uploaded tool. The client
 * never decides access itself; it only reflects the server's answer, and the
 * underlying rows stay protected by RLS regardless of what this returns.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useImpersonation } from '@/hooks/useImpersonation';

export function useToolAccess(slug: string) {
  const { user } = useAuth();
  const { isImpersonating, impersonatedUserId } = useImpersonation();
  const effectiveUserId = isImpersonating ? impersonatedUserId : user?.id;
  const [allowed, setAllowed] = useState<boolean | null>(null);

  const check = useCallback(async () => {
    if (!effectiveUserId) { setAllowed(null); return; }
    const { data, error } = await supabase.rpc('can_use_tool', {
      _user_id: effectiveUserId,
      _tool_slug: slug,
    });
    setAllowed(error ? false : data === true);
  }, [effectiveUserId, slug]);

  useEffect(() => { void check(); }, [check]);

  return { allowed, loading: allowed === null, refresh: check };
}
