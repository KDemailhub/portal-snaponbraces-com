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
    const { data: org } = await supabase
      .from('organisations')
      .select('id')
      .eq('is_default', true)
      .maybeSingle();

    let q = supabase.from('org_modules').select('module, enabled, org_id').eq('enabled', false);
    if (org?.id) q = q.eq('org_id', org.id);
    const { data, error } = await q;

    // Fail-open on read error: enablement is a tenant feature toggle, not the
    // security boundary (permissions remain enforced server-side).
    setDisabled(error ? new Set() : new Set((data || []).map((r) => r.module as string)));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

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
