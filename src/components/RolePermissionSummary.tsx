import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { roleDefinition } from '@/lib/role-vocabulary';

type Permission = { id: string; module: string; action: string };

export default function RolePermissionSummary({ role }: { role: string }) {
  const definition = roleDefinition(role);
  const [summary, setSummary] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    if (role === 'admin') {
      setSummary('every part of the app that is turned on, plus admin tasks');
      setFailed(false);
      return () => { current = false; };
    }
    setLoading(true);
    setFailed(false);
    void (async () => {
      const [permissionsResult, grantsResult] = await Promise.all([
        supabase.from('permissions').select('id, module, action'),
        supabase.from('role_permissions').select('permission_id').eq('role', role).eq('scope', 'global'),
      ]);
      if (!current) return;
      if (permissionsResult.error || grantsResult.error) {
        setFailed(true);
        setSummary('');
        setLoading(false);
        return;
      }
      const grantedIds = new Set((grantsResult.data ?? []).map((row) => row.permission_id));
      const granted = ((permissionsResult.data ?? []) as Permission[]).filter((permission) => grantedIds.has(permission.id));
      const byModule = new Map<string, Set<string>>();
      granted.forEach((permission) => {
        const actions = byModule.get(permission.module) ?? new Set<string>();
        actions.add(permission.action);
        byModule.set(permission.module, actions);
      });
      const text = Array.from(byModule.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([module, actions]) => `${module} (${Array.from(actions).sort().join(', ')})`)
        .join(' · ');
      setSummary(text || 'no default permissions');
      setLoading(false);
    })();
    return () => { current = false; };
  }, [role]);

  const prefix = useMemo(() => definition?.description ?? 'Custom role', [definition]);

  return (
    <div className="space-y-1 text-xs text-muted-foreground" aria-live="polite">
      <p>{prefix}.</p>
      <p>
        <span className="font-medium text-foreground">This role can:</span>{' '}
        {loading ? 'checking current permissions…' : failed ? 'permissions could not be loaded' : summary}.
      </p>
    </div>
  );
}
