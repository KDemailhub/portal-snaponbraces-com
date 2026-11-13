/**
 * AdminRolePermissions — admin editor for ROLE defaults (not per-user overrides).
 *
 * For each role (built-in + custom_roles), shows a tri-state grid (Grant /
 * Deny-via-absence / Inherit-from-base for custom roles). Saving writes
 * INSERT/DELETE rows on `role_permissions` and emits an audit_logs entry.
 *
 * Companion of `PermissionMatrixDialog` (which edits per-user overrides).
 * Together they replace `AdminPermissionsMatrix` (read-only).
 */
import { useEffect, useMemo, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import WorkspaceSetupBanner from '@/components/WorkspaceSetupBanner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { Loader2, Check, X, Minus, ShieldCheck, Plus, Copy, Save } from 'lucide-react';
import { cn } from '@/lib/utils';
import { moduleLabel } from '@/lib/module-labels';

interface Perm { id: string; module: string; action: string; resource: string | null }
interface RP { role: string; permission_id: string }
interface CustomRole { id: string; key: string; label: string; base_role: string }

const BUILT_IN_ROLES = [
  'admin','doctor','clinic','lab','user',
  'coordinator','customer_agent','sales','accounts',
  'production','designer','dispatch','receptionist','patient',
];

export default function AdminRolePermissions() {
  useDocumentTitle('Roles & Permissions');
  const { user } = useAuth();
  const { isAdmin } = useRole();

  const [perms, setPerms] = useState<Perm[]>([]);
  const [rolePerms, setRolePerms] = useState<RP[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeRole, setActiveRole] = useState<string>('coordinator');
  const [draft, setDraft] = useState<Set<string>>(new Set()); // permission_ids granted in draft
  const [original, setOriginal] = useState<Set<string>>(new Set());
  const [newRoleOpen, setNewRoleOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [pRes, rpRes, crRes] = await Promise.all([
      supabase.from('permissions').select('id, module, action, resource').order('module').order('action'),
      supabase.from('role_permissions').select('role, permission_id').eq('scope', 'global'),
      supabase.from('custom_roles' as any).select('id, key, label, base_role').order('label'),
    ]);
    setPerms((pRes.data || []) as Perm[]);
    setRolePerms((rpRes.data || []) as RP[]);
    setCustomRoles(((crRes.data as unknown) || []) as CustomRole[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Rebuild draft when active role changes
  useEffect(() => {
    const set = new Set<string>(rolePerms.filter(r => r.role === activeRole).map(r => r.permission_id));
    setDraft(set);
    setOriginal(new Set(set));
  }, [activeRole, rolePerms]);

  const allRoles = useMemo(() => {
    const c = customRoles.map(r => r.key);
    return Array.from(new Set([...BUILT_IN_ROLES, ...c]));
  }, [customRoles]);

  const grouped = useMemo(() => {
    const byModule = new Map<string, Perm[]>();
    for (const p of perms) {
      if (!byModule.has(p.module)) byModule.set(p.module, []);
      byModule.get(p.module)!.push(p);
    }
    return Array.from(byModule.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [perms]);

  const toggle = (id: string) => {
    const next = new Set(draft);
    if (next.has(id)) next.delete(id); else next.add(id);
    setDraft(next);
  };

  const cloneFrom = (sourceRole: string) => {
    const set = new Set<string>(rolePerms.filter(r => r.role === sourceRole).map(r => r.permission_id));
    setDraft(set);
    toast.info(`Cloned grants from "${sourceRole}" — review and Save.`);
  };

  const diff = useMemo(() => {
    const adds: string[] = [];
    const removes: string[] = [];
    for (const id of draft) if (!original.has(id)) adds.push(id);
    for (const id of original) if (!draft.has(id)) removes.push(id);
    return { adds, removes };
  }, [draft, original]);

  const save = async () => {
    if (activeRole === 'admin') {
      toast.error('Admin role is short-circuited and cannot be edited here.');
      return;
    }
    if (diff.adds.length === 0 && diff.removes.length === 0) {
      toast.info('No changes.');
      return;
    }
    setSaving(true);
    try {
      if (diff.adds.length > 0) {
        const rows = diff.adds.map(pid => ({ role: activeRole, permission_id: pid }));
        const { error } = await supabase.from('role_permissions').insert(rows);
        if (error) throw error;
      }
      if (diff.removes.length > 0) {
        const { error } = await supabase
          .from('role_permissions')
          .delete()
          .eq('scope', 'global')
          .eq('role', activeRole)
          .in('permission_id', diff.removes);
        if (error) throw error;
      }
      const keyOf = (id: string) => {
        const p = perms.find(pp => pp.id === id);
        return p ? (p.resource ? `${p.module}.${p.action}.${p.resource}` : `${p.module}.${p.action}`) : id;
      };
      await logAction({
        action: 'Role Defaults Updated',
        target_type: 'role',
        target_id: activeRole,
        target_name: activeRole,
        user_id: user?.id ?? '',
        user_name: user?.email ?? '',
        details: `+${diff.adds.length} grants, -${diff.removes.length} grants`,
        old_value: diff.removes.map(keyOf).join(','),
        new_value: diff.adds.map(keyOf).join(','),
        severity: 'critical',
      });
      toast.success(`Saved role defaults for "${activeRole}".`);
      await load();
    } catch (e) {
      console.error(e);
      toast.error('Failed to save role defaults');
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return <div className="container py-10 text-sm text-muted-foreground">Admin only.</div>;
  }

  return (
    <div className="container max-w-full py-6 space-y-4">
      <WorkspaceSetupBanner tab="access" label="Access & Roles" />
      <header className="flex items-center gap-3">
        <ShieldCheck className="w-6 h-6 text-primary" />
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Roles & Permissions</h1>
          <p className="text-xs text-muted-foreground">Choose what each role can do. To change access for one person, use the Team page.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setNewRoleOpen(true)}>
          <Plus className="w-4 h-4 mr-1" /> New custom role
        </Button>
      </header>

      <Tabs value={activeRole} onValueChange={setActiveRole}>
        <ScrollArea className="w-full whitespace-nowrap">
          <TabsList className="inline-flex w-max">
            {allRoles.map(r => (
              <TabsTrigger key={r} value={r} className="capitalize">{r.replace(/_/g, ' ')}</TabsTrigger>
            ))}
          </TabsList>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>

        {allRoles.map(r => (
          <TabsContent key={r} value={r} className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 border-b pb-3">
              <span className="text-xs text-muted-foreground mr-2">Clone defaults from:</span>
              {['coordinator','accounts','production','doctor','receptionist'].filter(s => s !== activeRole).map(src => (
                <Button key={src} size="sm" variant="outline" onClick={() => cloneFrom(src)}>
                  <Copy className="w-3 h-3 mr-1" /> {src}
                </Button>
              ))}
              <div className="ml-auto flex items-center gap-2">
                {(diff.adds.length > 0 || diff.removes.length > 0) && (
                  <Badge variant="outline" className="text-[10px]">
                    {diff.adds.length > 0 && <span className="text-success">+{diff.adds.length}</span>}
                    {diff.adds.length > 0 && diff.removes.length > 0 && <span className="mx-1">·</span>}
                    {diff.removes.length > 0 && <span className="text-destructive">−{diff.removes.length}</span>}
                  </Badge>
                )}
                <Button size="sm" onClick={save} disabled={saving || activeRole === 'admin'}>
                  {saving ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Save className="w-3 h-3 mr-1" />}
                  Save defaults
                </Button>
              </div>
            </div>

            {activeRole === 'admin' && (
              <Card className="p-3 text-xs text-muted-foreground bg-muted/30">
                Admins always pass every permission check (server-side <code>has_permission</code> short-circuits). Nothing to edit here.
              </Card>
            )}

            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading…
              </div>
            ) : (
              <Card className="p-0 overflow-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-muted z-10">
                    <tr>
                      <th className="text-left px-3 py-2 sticky left-0 bg-muted">Area</th>
                      <th className="text-left px-3 py-2">Permission</th>
                      <th className="text-center px-3 py-2 w-20">Granted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grouped.map(([module, list]) => (
                      list.map((p, i) => (
                        <tr key={p.id} className="border-t hover:bg-muted/40">
                          {i === 0 && (
                            <td rowSpan={list.length} className="px-3 py-1.5 sticky left-0 bg-card font-medium capitalize align-top">
                              {moduleLabel(module)}
                            </td>
                          )}
                          <td className="px-3 py-1.5">
                            <span className="capitalize">{p.action}</span>
                            {p.resource && <span className="text-muted-foreground">  · {p.resource}</span>}
                          </td>
                          <td className="text-center px-3 py-1.5">
                            <button
                              type="button"
                              onClick={() => activeRole !== 'admin' && toggle(p.id)}
                              disabled={activeRole === 'admin'}
                              className={cn(
                                'inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors',
                                draft.has(p.id)
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-background text-muted-foreground/40 border-dashed border-muted-foreground/30',
                                activeRole === 'admin' && 'opacity-40 cursor-not-allowed',
                              )}
                              title={draft.has(p.id) ? 'Granted — click to revoke' : 'Not granted — click to grant'}
                            >
                              {draft.has(p.id) ? <Check className="h-3.5 w-3.5" /> : <Minus className="h-3 w-3 opacity-50" />}
                            </button>
                          </td>
                        </tr>
                      ))
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </TabsContent>
        ))}
      </Tabs>

      <NewCustomRoleDialog
        open={newRoleOpen}
        onOpenChange={setNewRoleOpen}
        onCreated={async (key) => {
          await load();
          setActiveRole(key);
        }}
        adminId={user?.id ?? null}
      />
    </div>
  );
}

function NewCustomRoleDialog({
  open, onOpenChange, onCreated, adminId,
}: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (key: string) => void; adminId: string | null }) {
  const [label, setLabel] = useState('');
  const [base, setBase] = useState<string>('coordinator');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!label.trim()) return toast.error('Label required');
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (!key) return toast.error('Invalid label');
    setBusy(true);
    try {
      const { error } = await supabase.from('custom_roles' as any).insert({
        key, label: label.trim(), base_role: base, created_by: adminId,
      });
      if (error) throw error;
      // Seed grants from base role
      const { data: baseGrants } = await supabase
        .from('role_permissions').select('permission_id').eq('role', base).eq('scope', 'global');
      if (baseGrants && baseGrants.length > 0) {
        const rows = baseGrants.map((g: any) => ({ role: key, permission_id: g.permission_id }));
        await supabase.from('role_permissions').insert(rows);
      }
      toast.success(`Created custom role "${label}"`);
      onCreated(key);
      onOpenChange(false);
      setLabel(''); setBase('coordinator');
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to create role');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New custom role</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs">Display label</Label>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Lab QA Lead" />
          </div>
          <div>
            <Label className="text-xs">Clone defaults from</Label>
            <Select value={base} onValueChange={setBase}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {BUILT_IN_ROLES.map(r => <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <p className="text-[11px] text-muted-foreground">
            A custom role is real: assign it to a person on their People page ("Change job role") and its switches below
            replace their base role's switches everywhere in the app. The person keeps their base role, so the data they
            can reach stays capped at that base role.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Plus className="w-4 h-4 mr-1" />}
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
