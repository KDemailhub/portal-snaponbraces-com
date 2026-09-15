/**
 * CustomRoleDialog — assign ONE custom role on top of a person's base role.
 *
 * The base role stays untouched in `user_roles` (database row-level security is
 * written against those base names and still caps what data the person can
 * reach). A custom role only replaces the base role's grants in the permissions
 * grid, mirroring SQL `has_permission`.
 *
 * The dialog previews the resulting access — pages that would open and the
 * modules/actions allowed — before anything is saved.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import RolePermissionSummary from '@/components/RolePermissionSummary';
import { logAction } from '@/lib/audit';

const NONE = '__none__';

type CustomRole = { key: string; label: string; base_role: string };

export default function CustomRoleDialog({
  open,
  onOpenChange,
  userId,
  userName,
  baseRole,
  currentKey,
  adminId,
  adminName,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  userId: string;
  userName: string;
  baseRole: string;
  currentKey: string | null;
  adminId: string;
  adminName: string;
  onSaved: () => void;
}) {
  const [roles, setRoles] = useState<CustomRole[]>([]);
  const [selected, setSelected] = useState<string>(currentKey ?? NONE);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setSelected(currentKey ?? NONE); }, [currentKey, open]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void (async () => {
      const { data, error } = await supabase
        .from('custom_roles')
        .select('key, label, base_role')
        .order('label');
      if (!live) return;
      if (error) { setLoadFailed(true); return; }
      setLoadFailed(false);
      setRoles((data ?? []) as CustomRole[]);
    })();
    return () => { live = false; };
  }, [open]);

  const effectiveRole = selected === NONE ? baseRole : selected;

  // Page count comes from the same grid rows the app reads: module 'route'.
  const countPages = useCallback(async (role: string) => {
    setPageCount(null);
    const [permsRes, grantsRes] = await Promise.all([
      supabase.from('permissions').select('id').eq('module', 'route').eq('action', 'open'),
      supabase.from('role_permissions').select('permission_id').eq('role', role).eq('scope', 'global'),
    ]);
    if (permsRes.error || grantsRes.error) { setPageCount(null); return; }
    const routeIds = new Set((permsRes.data ?? []).map((r) => r.id));
    setPageCount((grantsRes.data ?? []).filter((g) => routeIds.has(g.permission_id)).length);
  }, []);

  useEffect(() => { if (open) void countPages(effectiveRole); }, [open, effectiveRole, countPages]);

  const selectedRole = useMemo(() => roles.find((r) => r.key === selected) ?? null, [roles, selected]);

  const save = async () => {
    setBusy(true);
    try {
      if (selected === NONE) {
        const { error } = await supabase.from('user_custom_roles').delete().eq('user_id', userId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('user_custom_roles')
          .upsert({ user_id: userId, role_key: selected, assigned_by: adminId }, { onConflict: 'user_id' });
        if (error) throw error;
      }
      await logAction({
        action: 'Custom Role Assigned',
        target_type: 'user',
        target_id: userId,
        target_name: userName,
        user_id: adminId,
        user_name: adminName,
        details: `Base role ${baseRole}; grid role ${selected === NONE ? baseRole : selected}`,
        old_value: currentKey ?? '',
        new_value: selected === NONE ? '' : selected,
        severity: 'critical',
      });
      toast.success(selected === NONE ? 'Custom role removed' : `Custom role set to "${selectedRole?.label ?? selected}"`);
      onSaved();
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error('Could not save the role. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>What this person does</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            This picks the set of things {userName} may do. It does not change which organisation or
            record they belong to, and it does not widen the data they can reach — that stays at their
            base role, <span className="font-medium text-foreground">{baseRole}</span>.
          </p>

          <div>
            <Label className="text-xs">Job role</Label>
            <Select value={selected} onValueChange={setSelected}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Base role only ({baseRole})</SelectItem>
                {roles.map((r) => (
                  <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {loadFailed && (
              <p className="mt-1 text-xs text-destructive">Custom roles could not be loaded, so only the base role can be chosen right now.</p>
            )}
            {!loadFailed && roles.length === 0 && (
              <p className="mt-1 text-xs text-muted-foreground">No custom roles exist yet. Create one under Roles &amp; Permissions.</p>
            )}
          </div>

          <div className="rounded-md border bg-muted/40 p-3 space-y-1">
            <p className="text-xs font-medium">After saving, this person would have:</p>
            <p className="text-xs">
              {pageCount === null ? 'Counting pages…' : `${pageCount} page${pageCount === 1 ? '' : 's'} they can open`}
            </p>
            <RolePermissionSummary role={effectiveRole} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={busy || selected === (currentKey ?? NONE)}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
