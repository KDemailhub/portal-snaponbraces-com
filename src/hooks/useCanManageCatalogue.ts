/**
 * The global Shop catalogue (products, categories, price-list links, item-request
 * review) is managed by app admins, or internal staff with the Shop · manage
 * switch — never by client organisation members. Mirrors SQL can_manage_catalogue.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export function useCanManageCatalogue() {
  const { user } = useAuth();
  const [state, setState] = useState<{ loading: boolean; allowed: boolean }>({ loading: true, allowed: false });
  useEffect(() => {
    let cancelled = false;
    if (!user) { setState({ loading: false, allowed: false }); return; }
    supabase.rpc('can_manage_catalogue' as never, { _user: user.id } as never).then(({ data, error }) => {
      if (!cancelled) setState({ loading: false, allowed: !error && data === true });
    });
    return () => { cancelled = true; };
  }, [user]);
  return state;
}
