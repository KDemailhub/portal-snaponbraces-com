/**
 * usePermissions — data-driven RBAC reader.
 *
 * Loads the resolved set of (module, action) tuples for the effective user
 * exactly once per session and exposes a `can(module, action)` helper plus
 * the raw `Set<string>` so guards stay cheap.
 *
 * The effective set = role_permissions(role) ∪ overrides(grant=true) − overrides(grant=false).
 * Admin always returns true (server `has_permission` mirrors this).
 */
import { createContext, useContext, useEffect, useMemo, useState, useCallback, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthBootstrap } from './useAuthBootstrap';
import { useAuth } from './useAuth';
import { useImpersonation } from './useImpersonation';

export type PermModule =
  | 'clinical' | 'design' | 'production' | 'dispatch'
  | 'invoicing' | 'finance' | 'crm' | 'communications'
  | 'assets' | 'kanban' | 'audit' | 'settings' | 'presets' | 'kiosk';

export type PermAction =
  | 'view' | 'create' | 'edit' | 'approve' | 'delete' | 'export' | 'administer';

interface PermissionsState {
  loading: boolean;
  /** Set of "module.action" strings effectively granted to the user. */
  set: Set<string>;
  /** Convenience predicate. Admin always returns true. */
  can: (module: PermModule, action: PermAction) => boolean;
  refresh: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsState>({
  loading: true,
  set: new Set(),
  can: () => false,
  refresh: async () => {},
});

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { isImpersonating, impersonatedUserId } = useImpersonation();
  const { role, loading: bootstrapLoading } = useAuthBootstrap();
  const effectiveUserId = isImpersonating ? impersonatedUserId : user?.id;
  const isAdmin = role === 'admin';

  const [set, setSet] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!effectiveUserId || !role) {
      setSet(new Set());
      setLoading(false);
      return;
    }
    if (isAdmin) {
      // Admin short-circuits; `can` returns true for everything.
      setSet(new Set(['*']));
      setLoading(false);
      return;
    }

    setLoading(true);
    const [permsRes, roleRes, overrideRes] = await Promise.all([
      supabase.from('permissions').select('id, module, action'),
      supabase.from('role_permissions').select('permission_id').eq('role', role),
      supabase
        .from('user_permission_overrides')
        .select('permission_id, granted')
        .eq('user_id', effectiveUserId),
    ]);

    const allPerms = (permsRes.data || []) as Array<{ id: string; module: string; action: string }>;
    const idToKey = new Map(allPerms.map((p) => [p.id, `${p.module}.${p.action}`]));

    const next = new Set<string>();
    for (const r of (roleRes.data || []) as Array<{ permission_id: string }>) {
      const k = idToKey.get(r.permission_id);
      if (k) next.add(k);
    }
    for (const o of (overrideRes.data || []) as Array<{ permission_id: string; granted: boolean }>) {
      const k = idToKey.get(o.permission_id);
      if (!k) continue;
      if (o.granted) next.add(k);
      else next.delete(k);
    }
    setSet(next);
    setLoading(false);
  }, [effectiveUserId, role, isAdmin]);

  useEffect(() => {
    if (bootstrapLoading) return;
    load();
  }, [bootstrapLoading, load]);

  // Realtime: refresh on override or role-permission changes
  useEffect(() => {
    if (!effectiveUserId) return;
    const ch = supabase
      .channel(`perms-${effectiveUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_permission_overrides', filter: `user_id=eq.${effectiveUserId}` },
        () => load()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'role_permissions' },
        () => load()
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [effectiveUserId, load]);

  const can = useCallback(
    (module: PermModule, action: PermAction) => {
      if (set.has('*')) return true;
      return set.has(`${module}.${action}`);
    },
    [set]
  );

  const value = useMemo<PermissionsState>(
    () => ({ loading, set, can, refresh: load }),
    [loading, set, can, load]
  );

  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
}

export function usePermissions() {
  return useContext(PermissionsContext);
}
