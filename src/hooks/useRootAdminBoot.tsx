/**
 * Bootstrap the root admin account once per browser session.
 * Idempotent on the server side — calls the `ensure-root-admin`
 * edge function which never updates an existing user (to avoid
 * invalidating sessions). Guarantees inkd@kdx.8shield.net retains
 * the 'admin' role even if user_roles was wiped manually.
 */
import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { ensureRootAdmin } from '@/lib/ensure-root-admin.functions';

const SESSION_KEY = 'inkd.root_admin_checked.v1';

export function useRootAdminBoot() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (sessionStorage.getItem(SESSION_KEY)) return;
    // Only run when an authenticated session exists — the edge function
    // requires a Bearer token and will 401 for anonymous callers (e.g. /auth).
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return;
      sessionStorage.setItem(SESSION_KEY, '1');
      ensureRootAdmin().catch((e) => {
        console.warn('[boot] ensure-root-admin failed (non-fatal):', e?.message ?? e);
      });
    });
  }, []);
}
