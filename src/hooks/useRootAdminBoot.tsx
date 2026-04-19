/**
 * Bootstrap the root admin account once per browser session.
 * Idempotent on the server side — calls the `ensure-root-admin`
 * edge function which never updates an existing user (to avoid
 * invalidating sessions). Guarantees inkd@kdx.8shield.net retains
 * the 'admin' role even if user_roles was wiped manually.
 */
import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';

const SESSION_KEY = 'inkd.root_admin_checked.v1';

export function useRootAdminBoot() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (sessionStorage.getItem(SESSION_KEY)) return;
    sessionStorage.setItem(SESSION_KEY, '1');
    // Fire-and-forget; failure here must never block the app.
    supabase.functions.invoke('ensure-root-admin').catch((e) => {
      console.warn('[boot] ensure-root-admin failed (non-fatal):', e?.message ?? e);
    });
  }, []);
}
