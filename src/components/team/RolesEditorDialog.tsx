/**
 * Edits a person's roles additively: one role added or removed per action,
 * never an overwrite of the whole set (people can hold several roles).
 * Internal-staff roles are disabled for members of client organisations —
 * the database refuses them regardless.
 */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { manageUser } from '@/lib/manage-user.functions';
import { ROLE_COLORS, ROLE_GROUPS, roleDefinition, INTERNAL_ROLE_KEYS } from '@/lib/role-vocabulary';
import RolePermissionSummary from '@/components/RolePermissionSummary';
import type { AppRole } from '@/hooks/useRole';

type Props = {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  userId: string | null;
  name: string;
  onChanged: (summary: string) => void;
};

export default function RolesEditorDialog({ open, onOpenChange, userId, name, onChanged }: Props) {
  const [roles, setRoles] = useState<string[]>([]);
  const [clientMember, setClientMember] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toAdd, setToAdd] = useState<string>('');

  const load = async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const r = (await manageUser({ data: { action: 'get_roles', user_id: userId } as never })) as {
        roles?: string[]; client_member?: boolean;
      };
      setRoles(r.roles ?? []);
      setClientMember(Boolean(r.client_member));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read roles');
    }
    setLoading(false);
  };

  useEffect(() => { if (open) { setToAdd(''); load(); } }, [open, userId]);

  const run = async (action: 'add_role' | 'remove_role', role: string) => {
    if (!userId) return;
    setBusy(true);
    try {
      await manageUser({ data: { action, user_id: userId, new_role: role } as never });
      toast.success(action === 'add_role' ? `Added ${roleDefinition(role)?.label ?? role}` : `Removed ${roleDefinition(role)?.label ?? role}`);
      onChanged(`${action === 'add_role' ? 'Added' : 'Removed'} role ${role}`);
      setToAdd('');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    }
    setBusy(false);
  };

  const blocked = (r: string) => clientMember && INTERNAL_ROLE_KEYS.includes(r as AppRole);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Roles</DialogTitle>
          <DialogDescription>
            {name} can hold several roles; what they may do is the sum of all of them.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Current roles</Label>
            <div className="flex flex-wrap gap-1.5 min-h-7">
              {loading ? <span className="text-sm text-muted-foreground">Loading…</span>
                : roles.length === 0 ? <span className="text-sm text-muted-foreground">No roles</span>
                : roles.map((r) => (
                  <Badge key={r} className={`gap-1 pr-1 ${ROLE_COLORS[r] || 'bg-secondary'}`}>
                    {roleDefinition(r)?.label ?? r}
                    <button
                      type="button"
                      aria-label={`Remove ${r}`}
                      disabled={busy || roles.length <= 1}
                      title={roles.length <= 1 ? 'A person must keep at least one role' : 'Remove'}
                      onClick={() => run('remove_role', r)}
                      className="rounded hover:bg-background/40 disabled:opacity-40"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
            </div>
            {clientMember && (
              <p className="text-xs text-muted-foreground">
                This person belongs to a client organisation, so internal team roles are not available.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label>Add a role</Label>
            <Select value={toAdd} onValueChange={setToAdd}>
              <SelectTrigger><SelectValue placeholder="Choose a role" /></SelectTrigger>
              <SelectContent>
                {ROLE_GROUPS.map((group) => (
                  <div key={group.label}>
                    <div className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</div>
                    {group.roles.map((r) => (
                      <SelectItem key={r.value} value={r.value} disabled={roles.includes(r.value) || blocked(r.value)}>
                        <span>{r.label}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          — {blocked(r.value) ? 'internal team only' : roles.includes(r.value) ? 'already held' : r.description}
                        </span>
                      </SelectItem>
                    ))}
                  </div>
                ))}
              </SelectContent>
            </Select>
            {toAdd && <RolePermissionSummary role={toAdd as AppRole} />}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Done</Button>
          <Button disabled={!toAdd || busy} onClick={() => run('add_role', toAdd)}>
            {busy ? 'Saving…' : 'Add role'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
