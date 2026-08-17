/**
 * OrgRoleDialog — change what someone is INSIDE this organisation.
 *
 * Two guards are visible here and re-checked in the database:
 *   - capped escalation: the org role can never exceed what the person's global
 *     role supports (public.org_role_cap)
 *   - owner/admin, in either direction, is a platform-admin act
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { toast } from 'sonner';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';

const ORG_ROLES = ['viewer', 'member', 'admin', 'owner'] as const;
const RANK: Record<string, number> = { owner: 4, admin: 3, member: 2, manager: 2, viewer: 1 };

export type OrgRoleTarget = {
  user_id: string; label: string; org_role: string | null; global_role: string | null;
};

export default function OrgRoleDialog({
  orgId, target, isPlatformAdmin, onClose, onSaved,
}: {
  orgId: string;
  target: OrgRoleTarget | null;
  isPlatformAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [role, setRole] = useState<string>('member');
  const [cap, setCap] = useState<string | null>(null);
  const { busy, stage, run } = useSubmitGuard();

  useEffect(() => {
    if (!target) return;
    setRole(target.org_role || 'member');
    void (async () => {
      const { data } = await supabase.rpc('org_role_cap', { _global_role: target.global_role ?? 'user' } as never);
      setCap((data as string) ?? null);
    })();
  }, [target]);

  if (!target) return null;

  const capRank = RANK[cap ?? ''] ?? 0;
  const blockedElevated = !isPlatformAdmin && (RANK[role] >= 3 || RANK[target.org_role ?? ''] >= 3);

  const save = () =>
    run(async () => {
      const { error } = await supabase.rpc('set_org_role', {
        _org: orgId, _user: target.user_id, _role: role,
        _reason: 'Changed in Organisation → People',
      } as never);
      if (error) { toast.error(error.message); return; }
      toast.success(`${target.label} is now ${role} in this organisation.`);
      onSaved();
      onClose();
    });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Organisation role</DialogTitle>
          <DialogDescription>{target.label} — global role {target.global_role || 'none'}, capped at {cap || '—'}.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label>Role in this organisation</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ORG_ROLES.map((r) => (
                  <SelectItem key={r} value={r} disabled={(RANK[r] ?? 0) > capRank}>
                    {r}{(RANK[r] ?? 0) > capRank ? ' — above their global role' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="text-xs text-muted-foreground">
            Current: <Badge variant="outline">{target.org_role || 'none'}</Badge>
          </div>
          {blockedElevated && (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">Setting or changing an owner/admin requires a platform administrator.</AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {blockedElevated ? (
            <SubmitButton notPermitted notPermittedReason="Owner and admin changes are made by a platform administrator">Save role</SubmitButton>
          ) : (
            <SubmitButton busy={busy} stage={stage} onClick={save}>Save role</SubmitButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
