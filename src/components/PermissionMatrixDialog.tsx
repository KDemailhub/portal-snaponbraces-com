/**
 * PermissionMatrixDialog — admin UI to fine-tune a user's permissions.
 *
 * Loads the catalog from `permissions`, the user's role default from
 * `role_permissions`, and any pre-existing overrides from
 * `user_permission_overrides`. Renders a tri-state matrix (Inherit / Grant /
 * Deny) and writes the diff back, with one audit_logs entry per change.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import { Check, Minus, X, RotateCcw, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AppRole } from '@/hooks/useRole';

type Tri = 'inherit' | 'grant' | 'deny';

interface Perm { id: string; module: string; action: string }
interface Override { permission_id: string; granted: boolean }

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  userId: string;
  userName: string;
  userRole: AppRole;
  currentAdminId: string;
  currentAdminName: string;
}

const ACTION_ORDER = ['view', 'create', 'edit', 'approve', 'delete', 'export', 'administer'];
const MODULE_ORDER = [
  'clinical', 'design', 'production', 'dispatch',
  'invoicing', 'finance', 'crm', 'communications',
  'assets', 'kanban', 'audit', 'settings', 'presets', 'kiosk',
];

const TEMPLATES: { name: string; description: string; grants: Array<[string, string]>; denies?: Array<[string, string]> }[] = [
  {
    name: 'Clinic-only viewer',
    description: 'View clinical, communications, assets only',
    grants: [['clinical', 'view'], ['communications', 'view'], ['assets', 'view']],
  },
  {
    name: 'Lab production lead',
    description: 'Full production + design + dispatch edit/approve, view billing',
    grants: [
      ['production', 'view'], ['production', 'create'], ['production', 'edit'], ['production', 'approve'], ['production', 'export'],
      ['design', 'view'], ['design', 'edit'], ['design', 'approve'],
      ['dispatch', 'view'], ['dispatch', 'edit'],
      ['invoicing', 'view'], ['assets', 'view'], ['assets', 'create'],
    ],
  },
  {
    name: 'Accounts read-only',
    description: 'View invoicing, finance, export billing data',
    grants: [['invoicing', 'view'], ['invoicing', 'export'], ['finance', 'view'], ['finance', 'export']],
    denies: [['invoicing', 'edit'], ['invoicing', 'approve'], ['invoicing', 'delete']],
  },
];

export default function PermissionMatrixDialog({ open, onOpenChange, userId, userName, userRole, currentAdminId, currentAdminName }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [perms, setPerms] = useState<Perm[]>([]);
  const [roleDefaults, setRoleDefaults] = useState<Set<string>>(new Set()); // permission_id
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map()); // permission_id -> granted
  const [original, setOriginal] = useState<Map<string, boolean>>(new Map());

  useEffect(() => {
    if (!open) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, userId, userRole]);

  const load = async () => {
    setLoading(true);
    const [permsRes, roleRes, ovRes] = await Promise.all([
      supabase.from('permissions').select('id, module, action'),
      supabase.from('role_permissions').select('permission_id').eq('role', userRole),
      supabase.from('user_permission_overrides').select('permission_id, granted').eq('user_id', userId),
    ]);
    setPerms((permsRes.data || []) as Perm[]);
    setRoleDefaults(new Set((roleRes.data || []).map((r: { permission_id: string }) => r.permission_id)));
    const ovMap = new Map<string, boolean>();
    for (const o of (ovRes.data || []) as Override[]) ovMap.set(o.permission_id, o.granted);
    setOverrides(new Map(ovMap));
    setOriginal(new Map(ovMap));
    setLoading(false);
  };

  const byMA = useMemo(() => {
    const m = new Map<string, Perm>();
    for (const p of perms) m.set(`${p.module}.${p.action}`, p);
    return m;
  }, [perms]);

  const currentState = (permId: string): Tri => {
    if (overrides.has(permId)) return overrides.get(permId) ? 'grant' : 'deny';
    return 'inherit';
  };

  const cycle = (permId: string) => {
    const s = currentState(permId);
    const next = new Map(overrides);
    if (s === 'inherit') next.set(permId, true); // grant
    else if (s === 'grant') next.set(permId, false); // deny
    else next.delete(permId); // back to inherit
    setOverrides(next);
  };

  const resetToRoleDefault = () => {
    setOverrides(new Map());
    toast.info('Reset to role default — click Save to persist.');
  };

  const applyTemplate = (tpl: typeof TEMPLATES[number]) => {
    const next = new Map(overrides);
    for (const [m, a] of tpl.grants) {
      const p = byMA.get(`${m}.${a}`);
      if (p) next.set(p.id, true);
    }
    for (const [m, a] of tpl.denies || []) {
      const p = byMA.get(`${m}.${a}`);
      if (p) next.set(p.id, false);
    }
    setOverrides(next);
    toast.info(`Applied template "${tpl.name}" — review diff and Save.`);
  };

  const diff = useMemo(() => {
    const changes: Array<{ permId: string; key: string; from: Tri; to: Tri }> = [];
    const allKeys = new Set<string>([...overrides.keys(), ...original.keys()]);
    for (const id of allKeys) {
      const before: Tri = original.has(id) ? (original.get(id) ? 'grant' : 'deny') : 'inherit';
      const after: Tri = overrides.has(id) ? (overrides.get(id) ? 'grant' : 'deny') : 'inherit';
      if (before !== after) {
        const p = perms.find((pp) => pp.id === id);
        changes.push({ permId: id, key: p ? `${p.module}.${p.action}` : id, from: before, to: after });
      }
    }
    return changes;
  }, [overrides, original, perms]);

  const save = async () => {
    if (diff.length === 0) {
      toast.info('No changes to save.');
      return;
    }
    setSaving(true);
    try {
      // Upserts (grant/deny) and deletes (back to inherit)
      const upserts = diff
        .filter((d) => d.to !== 'inherit')
        .map((d) => ({
          user_id: userId,
          permission_id: d.permId,
          granted: d.to === 'grant',
        }));
      const deletes = diff.filter((d) => d.to === 'inherit').map((d) => d.permId);

      if (upserts.length > 0) {
        const { error } = await supabase
          .from('user_permission_overrides')
          .upsert(upserts, { onConflict: 'user_id,permission_id' });
        if (error) throw error;
      }
      if (deletes.length > 0) {
        const { error } = await supabase
          .from('user_permission_overrides')
          .delete()
          .eq('user_id', userId)
          .in('permission_id', deletes);
        if (error) throw error;
      }

      // Audit: one combined entry summarising the change set + per-permission detail
      await logAction({
        action: 'Permissions Updated',
        target_type: 'user',
        target_id: userId,
        target_name: userName,
        user_id: currentAdminId,
        user_name: currentAdminName,
        details: diff.map((d) => `${d.key}: ${d.from} → ${d.to}`).join('; '),
        old_value: diff.map((d) => `${d.key}=${d.from}`).join(','),
        new_value: diff.map((d) => `${d.key}=${d.to}`).join(','),
        severity: 'critical',
      });

      toast.success(`Saved ${diff.length} permission change${diff.length === 1 ? '' : 's'}.`);
      setOriginal(new Map(overrides));
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error('Failed to save permissions');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>Permissions — {userName}</DialogTitle>
          <DialogDescription>
            Role default: <Badge variant="outline" className="capitalize">{userRole}</Badge>
            {' '}— click any cell to cycle <em>Inherit → Grant → Deny → Inherit</em>.
            Overrides win over the role default.
          </DialogDescription>
        </DialogHeader>

        {/* Templates + reset */}
        <div className="flex flex-wrap items-center gap-2 border-b pb-3">
          <span className="text-xs font-medium text-muted-foreground mr-1">Templates:</span>
          {TEMPLATES.map((t) => (
            <Button key={t.name} size="sm" variant="outline" onClick={() => applyTemplate(t)} title={t.description}>
              {t.name}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={resetToRoleDefault} className="ml-auto">
            <RotateCcw className="h-3 w-3 mr-1" /> Reset to role default
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading permissions…
          </div>
        ) : (
          <ScrollArea className="max-h-[50vh] pr-3">
            <table className="w-full text-xs border-separate border-spacing-0">
              <thead className="sticky top-0 bg-background z-10">
                <tr>
                  <th className="text-left p-2 font-medium text-muted-foreground border-b">Module</th>
                  {ACTION_ORDER.map((a) => (
                    <th key={a} className="p-2 font-medium text-muted-foreground capitalize border-b text-center">{a}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MODULE_ORDER.map((m) => (
                  <tr key={m} className="border-b hover:bg-muted/30">
                    <td className="p-2 font-medium capitalize">{m}</td>
                    {ACTION_ORDER.map((a) => {
                      const perm = byMA.get(`${m}.${a}`);
                      if (!perm) return <td key={a} className="p-2 text-center text-muted-foreground/30">—</td>;
                      const tri = currentState(perm.id);
                      const inheritsGranted = roleDefaults.has(perm.id);
                      return (
                        <td key={a} className="p-1 text-center">
                          <button
                            type="button"
                            onClick={() => cycle(perm.id)}
                            className={cn(
                              'inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors',
                              tri === 'grant' && 'bg-primary text-primary-foreground border-primary',
                              tri === 'deny' && 'bg-destructive text-destructive-foreground border-destructive',
                              tri === 'inherit' && (inheritsGranted
                                ? 'bg-muted/60 text-foreground border-muted-foreground/30'
                                : 'bg-background text-muted-foreground/40 border-dashed border-muted-foreground/30')
                            )}
                            title={
                              tri === 'inherit'
                                ? `Inherit from role (${inheritsGranted ? 'granted' : 'denied'})`
                                : tri === 'grant' ? 'Explicitly granted' : 'Explicitly denied'
                            }
                          >
                            {tri === 'grant' && <Check className="h-3.5 w-3.5" />}
                            {tri === 'deny' && <X className="h-3.5 w-3.5" />}
                            {tri === 'inherit' && (inheritsGranted ? <Check className="h-3 w-3 opacity-60" /> : <Minus className="h-3 w-3 opacity-50" />)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
        )}

        {/* Diff summary */}
        {diff.length > 0 && (
          <div className="border-t pt-3 max-h-32 overflow-auto rounded-md bg-muted/30 px-3 py-2 text-xs space-y-1">
            <div className="font-medium">Pending changes ({diff.length}):</div>
            {diff.map((d) => (
              <div key={d.permId} className="font-mono">
                <span className="text-muted-foreground">{d.key}</span>:{' '}
                <Badge variant="outline" className="text-[10px]">{d.from}</Badge>
                <span className="mx-1">→</span>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px]',
                    d.to === 'grant' && 'bg-primary/10 border-primary text-primary',
                    d.to === 'deny' && 'bg-destructive/10 border-destructive text-destructive'
                  )}
                >
                  {d.to}
                </Badge>
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          <div className="mr-auto flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded bg-primary" /> grant</span>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded bg-destructive" /> deny</span>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded border border-dashed border-muted-foreground/40" /> inherit</span>
          </div>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving || diff.length === 0}>
            {saving ? <><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Saving…</> : `Save ${diff.length || ''} change${diff.length === 1 ? '' : 's'}`.trim()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
