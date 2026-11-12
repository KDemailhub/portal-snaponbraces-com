/**
 * useOrgModules — reads the per-organisation module enablement rows and
 * exposes the same resolver semantics as SQL `public.org_module_enabled`.
 *
 * This is the ONLY client path for module enablement. `usePermissions.can()`
 * consults it before any grant, so navigation and route guards inherit the
 * gate automatically instead of holding a second config.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isGateableModule } from '@/lib/org-modules';

interface OrgModulesState {
  loading: boolean;
  /** Modules explicitly disabled for the active organisation. */
  disabled: Set<string>;
  /** Mirrors SQL: unknown module = enabled; 'settings' never gateable. */
  isModuleEnabled: (module: string | null | undefined) => boolean;
  refresh: () => Promise<void>;
}

const OrgModulesContext = createContext<OrgModulesState>({
  loading: true,
  disabled: new Set(),
  isModuleEnabled: () => true,
  refresh: async () => {},
});

export function OrgModulesProvider({ children }: { children: ReactNode }) {
  const [disabled, setDisabled] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    // Mirrors SQL org_module_enabled: resolve the CALLER'S OWN organisations
    // from their membership. There is deliberately no default-organisation
    // fallback — another tenant's configuration must never govern this user.
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth?.user?.id;
    if (!uid) {
      setDisabled(new Set());
      setLoading(false);
      return;
    }

    const { data: memberships } = await supabase
      .from('entity_users')
      .select('entity_id, org_id')
      .eq('user_id', uid)
      .is('removed_at', null);
    // A membership is either direct-to-organisation (org_id) or entity-scoped
    // (entity_id). Both shapes exist, and either column may be null.
    const entityIds = (memberships || [])
      .map((m) => m.entity_id as string | null)
      .filter((v): v is string => Boolean(v));

    const orgIds = new Set<string>();
    (memberships || []).forEach((m) => {
      const direct = (m as { org_id?: string | null }).org_id;
      if (direct) orgIds.add(direct);
    });
    if (entityIds.length > 0) {
      const [asOrg, viaEntity] = await Promise.all([
        supabase.from('organisations').select('id').in('id', entityIds),
        supabase.from('settings_entities').select('org_id').in('id', entityIds),
      ]);
      (asOrg.data || []).forEach((r) => orgIds.add(r.id as string));
      (viaEntity.data || []).forEach((r) => { if (r.org_id) orgIds.add(r.org_id as string); });
    }

    // No resolvable organisation: ungated, exactly as SQL does. Such a user
    // holds global grants only, and RLS still restricts every row.
    if (orgIds.size === 0) {
      setDisabled(new Set());
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from('org_modules')
      .select('module, enabled, org_id')
      .in('org_id', Array.from(orgIds));

    if (error) {
      // Fail-open on read error: enablement is a tenant feature toggle, not the
      // security boundary (permissions remain enforced server-side).
      setDisabled(new Set());
      setLoading(false);
      return;
    }

    // Enabled in ANY of the caller's organisations wins, and a missing row
    // counts as enabled — the same bool_or(COALESCE(enabled, true)) as SQL.
    const seen = new Map<string, { on: number; rows: number }>();
    (data || []).forEach((r) => {
      const key = r.module as string;
      const cur = seen.get(key) ?? { on: 0, rows: 0 };
      cur.rows += 1;
      if (r.enabled) cur.on += 1;
      seen.set(key, cur);
    });

    const next = new Set<string>();
    seen.forEach((v, module) => {
      // Disabled only when every one of the caller's orgs says so explicitly.
      if (v.on === 0 && v.rows === orgIds.size) next.add(module);
    });

    setDisabled(next);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Reload when the signed-in person changes. The provider mounts once at the
  // root, so without this a sign-in from /auth kept the signed-out result
  // (nothing disabled) until a page refresh, briefly showing menu items the
  // person's clinic has switched off. Token refreshes keep the same user and
  // are ignored to avoid needless reloads.
  useEffect(() => {
    let lastUserId: string | null | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const uid = session?.user?.id ?? null;
      if (lastUserId === undefined) { lastUserId = uid; return; }
      if (uid === lastUserId) return;
      lastUserId = uid;
      setLoading(true);
      // Defer so the auth callback never awaits database reads (avoids an
      // auth-client deadlock).
      setTimeout(() => { load(); }, 0);
    });
    return () => subscription.unsubscribe();
  }, [load]);

  useEffect(() => {
    const ch = supabase
      .channel('org-modules')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'org_modules' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  const isModuleEnabled = useCallback(
    (module: string | null | undefined) => {
      if (!module) return true;
      if (!isGateableModule(module)) return true;
      return !disabled.has(module);
    },
    [disabled]
  );

  const value = useMemo<OrgModulesState>(
    () => ({ loading, disabled, isModuleEnabled, refresh: load }),
    [loading, disabled, isModuleEnabled, load]
  );

  return <OrgModulesContext.Provider value={value}>{children}</OrgModulesContext.Provider>;
}

export function useOrgModules() {
  return useContext(OrgModulesContext);
}
