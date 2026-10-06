/**
 * usePermissions — data-driven RBAC reader.
 *
 * Loads the resolved set of permission keys for the effective user once per
 * session and exposes a `can(module, action, resource?)` helper.
 *
 * Keys are stored in three flavours so client-side checks mirror the SQL
 * `has_permission(_user, _module, _action, _resource)` precedence:
 *   - `${module}.${action}`                — module-wide grant
 *   - `${module}.${action}.${resource}`     — resource-specific grant
 *   - `!${module}.${action}.${resource}`    — resource-specific deny
 *   - `!${module}.${action}`                — module-wide deny
 *
 * Precedence on read: resource deny > module deny > resource grant > module grant.
 * Admin always returns true (server `has_permission` mirrors this).
 */
import { createContext, useContext, useEffect, useMemo, useState, useCallback, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthBootstrap } from './useAuthBootstrap';
import { useAuth } from './useAuth';
import { useImpersonation } from './useImpersonation';
import { useOrgModules } from './useOrgModules';
import { routeModule } from '@/lib/route-access';

export type PermModule =
  | 'clinical' | 'design' | 'production' | 'dispatch'
  | 'invoicing' | 'finance' | 'crm' | 'communications'
  | 'assets' | 'kanban' | 'audit' | 'settings' | 'presets' | 'kiosk'
  | 'inventory' | 'knowledge' | 'vendor' | 'analytics'
  | 'appointments' | 'tools' | 'critical_transitions' | 'storefront'
  // 'sharing' holds the share-link control: sharing.manage decides who may
  // create, copy and change public links and their PIN/expiry.
  | 'sharing'
  // 'delegation' holds the hand-over control: delegation.assign decides who may
  // hand a task, plan or phase to another person.
  | 'delegation'
  // Client service modules (switchable per organisation).
  | 'aligner_tracking' | 'case_planning' | 'aligner_manufacturing'
  // 'route' holds one row per page: `route.open.<page>` decides whether that
  // page opens for a role. Seeded from the page gates, editable in the grid.
  | 'route';

export type PermAction =
  | 'view' | 'create' | 'edit' | 'approve' | 'delete' | 'export' | 'administer'
  // 'review' separates checking content from publishing it (Knowledge Base).
  | 'review' | 'manage' | 'open' | 'download' | 'assign'
  // 'receive' separates booking goods into stock from approving the spend.
  | 'receive';

interface PermissionsState {
  loading: boolean;
  /** Set of resolved permission keys (see file header for format). */
  set: Set<string>;
  /** Convenience predicate. Admin always returns true. Optional resource for sub-module checks. */
  can: (module: PermModule, action: PermAction, resource?: string) => boolean;
  refresh: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsState>({
  loading: true,
  set: new Set(),
  can: () => false,
  refresh: async () => {},
});

interface PermRow { id: string; module: string; action: string; resource: string | null }

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { isImpersonating, impersonatedUserId } = useImpersonation();
  const { role, loading: bootstrapLoading } = useAuthBootstrap();
  const { isModuleEnabled, loading: modulesLoading } = useOrgModules();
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
    // A person may hold one custom role on top of their base role. When they do,
    // the custom role's grid grants REPLACE the base role's grants (mirrors SQL
    // has_permission). Row-level security still caps data at the base role.
    const customRes = await supabase
      .from('user_custom_roles')
      .select('role_key')
      .eq('user_id', effectiveUserId)
      .maybeSingle();
    // Without a custom role, grants are the union of every role the person holds
    // (mirrors SQL has_permission for multi-role accounts like coordinator + clinic).
    let gridRoles: string[] = [customRes.data?.role_key || role];
    if (!customRes.data?.role_key) {
      const held = await supabase.from('user_roles').select('role').eq('user_id', effectiveUserId).limit(20);
      const list = ((held.data as Array<{ role: string }> | null) ?? []).map((r) => r.role);
      if (list.length) gridRoles = Array.from(new Set([role, ...list]));
    }
    const [permsRes, roleRes, overrideRes] = await Promise.all([
      supabase.from('permissions').select('id, module, action, resource'),
      supabase.from('role_permissions').select('permission_id').in('role', gridRoles as never).eq('scope', 'global'),
      supabase
        .from('user_permission_overrides')
        .select('permission_id, granted')
        .eq('user_id', effectiveUserId),
    ]);

    const allPerms = (permsRes.data || []) as PermRow[];
    const idToKey = new Map<string, string>();
    for (const p of allPerms) {
      const key = p.resource ? `${p.module}.${p.action}.${p.resource}` : `${p.module}.${p.action}`;
      idToKey.set(p.id, key);
    }

    const next = new Set<string>();
    for (const r of (roleRes.data || []) as Array<{ permission_id: string }>) {
      const k = idToKey.get(r.permission_id);
      if (k) next.add(k);
    }
    for (const o of (overrideRes.data || []) as Array<{ permission_id: string; granted: boolean }>) {
      const k = idToKey.get(o.permission_id);
      if (!k) continue;
      if (o.granted) {
        next.add(k);
        next.delete(`!${k}`);
      } else {
        // store deny marker; also remove any positive grant at the same key
        next.add(`!${k}`);
        next.delete(k);
      }
    }
    setSet(next);
    setLoading(false);
  }, [effectiveUserId, role, isAdmin]);

  useEffect(() => {
    if (bootstrapLoading) return;
    load();
  }, [bootstrapLoading, load]);

  // Realtime: refresh on override or role-permission changes.
  // Narrowed to this user's overrides; role_permissions is rate-limited (≤1/60s).
  useEffect(() => {
    if (!effectiveUserId) return;
    let lastRoleRefresh = 0;
    const ch = supabase
      .channel(`perms-${effectiveUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_permission_overrides', filter: `user_id=eq.${effectiveUserId}` },
        () => load()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_custom_roles', filter: `user_id=eq.${effectiveUserId}` },
        () => load()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'role_permissions' },
        () => {
          const now = Date.now();
          if (now - lastRoleRefresh < 60_000) return;
          lastRoleRefresh = now;
          load();
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [effectiveUserId, load]);

  const can = useCallback(
    (module: PermModule, action: PermAction, resource?: string) => {
      // 0. Tenant module enablement — denies BEFORE any grant, including the
      //    admin short-circuit. Mirrors SQL has_permission step 0.
      if (!isModuleEnabled(module)) return false;
      // A page belongs to a service module; a switched-off module hides its pages (mirrors SQL route_module).
      if (module === 'route' && resource && !isModuleEnabled(routeModule(resource))) return false;
      if (set.has('*')) return true;
      const moduleKey = `${module}.${action}`;
      if (resource) {
        const resourceKey = `${moduleKey}.${resource}`;
        // 1. resource deny
        if (set.has(`!${resourceKey}`)) return false;
        // 2. module deny
        if (set.has(`!${moduleKey}`)) return false;
        // 3. resource grant
        if (set.has(resourceKey)) return true;
        // 4. module grant
        return set.has(moduleKey);
      }
      if (set.has(`!${moduleKey}`)) return false;
      return set.has(moduleKey);
    },
    [set, isModuleEnabled]
  );

  const value = useMemo<PermissionsState>(
    () => ({ loading: loading || modulesLoading, set, can, refresh: load }),
    [loading, modulesLoading, set, can, load]
  );

  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
}

export function usePermissions() {
  return useContext(PermissionsContext);
}
