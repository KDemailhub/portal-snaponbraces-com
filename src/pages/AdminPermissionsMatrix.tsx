/**
 * AdminPermissionsMatrix — read-only grid of role × (module.action) showing
 * who can do what. Admins use this to self-audit RBAC. Source of truth is
 * the database (`role_permissions` + `permissions`), so the matrix always
 * matches what the server enforces.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card } from '@/components/ui/card';
import { Loader2, Check, Minus, ShieldCheck } from 'lucide-react';

interface Perm { id: string; module: string; action: string; resource: string | null }
interface RP { role: string; permission_id: string }

export default function AdminPermissionsMatrix() {
  useDocumentTitle('Permissions matrix');
  const [perms, setPerms] = useState<Perm[]>([]);
  const [rolePerms, setRolePerms] = useState<RP[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const [{ data: p }, { data: rp }] = await Promise.all([
        supabase.from('permissions').select('id, module, action, resource').order('module').order('action'),
        supabase.from('role_permissions').select('role, permission_id').eq('scope', 'global'),
      ]);
      setPerms((p || []) as Perm[]);
      setRolePerms((rp || []) as RP[]);
      setLoading(false);
    })();
  }, []);

  const roles = useMemo(() => Array.from(new Set(rolePerms.map(r => r.role))).sort(), [rolePerms]);
  const grants = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    for (const r of rolePerms) {
      if (!map[r.role]) map[r.role] = new Set();
      map[r.role].add(r.permission_id);
    }
    // admin shortcut — has everything
    map['admin'] = new Set(perms.map(p => p.id));
    return map;
  }, [rolePerms, perms]);

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="container max-w-full py-6 space-y-4">
      <header className="flex items-center gap-3">
        <ShieldCheck className="w-6 h-6 text-primary" />
        <div>
          <h1 className="text-2xl font-bold">Permissions matrix</h1>
          <p className="text-xs text-muted-foreground">Live view of role-based access. Sourced directly from the database.</p>
        </div>
      </header>

      <Card className="p-0 overflow-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 bg-muted z-10">
            <tr>
              <th className="text-left px-2 py-2 sticky left-0 bg-muted">Module · action · resource</th>
              {roles.map(r => (
                <th key={r} className="px-2 py-2 capitalize whitespace-nowrap">{r}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {perms.map(p => (
              <tr key={p.id} className="border-t hover:bg-muted/40">
                <td className="px-2 py-1.5 sticky left-0 bg-card">
                  <span className="font-medium">{p.module}.{p.action}</span>
                  {p.resource && <span className="text-muted-foreground">·{p.resource}</span>}
                </td>
                {roles.map(r => {
                  const has = grants[r]?.has(p.id);
                  return (
                    <td key={r} className="text-center px-2 py-1.5">
                      {has ? <Check className="w-3.5 h-3.5 text-success mx-auto" /> : <Minus className="w-3 h-3 text-muted-foreground/40 mx-auto" />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <p className="text-[11px] text-muted-foreground">
        Admins always pass every check (server `has_permission` short-circuits). Edits to role grants must go through migrations to keep them auditable.
      </p>
    </div>
  );
}
