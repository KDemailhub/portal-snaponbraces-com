/**
 * One screen that adds a person: login + role + assignment + membership.
 * The live "projects they will see" figure is the same number the database
 * refuses to commit on when it reaches zero.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { provisionOrgMember } from '@/lib/provision-org-member.functions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, TriangleAlert, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';

const GLOBAL_ROLES = ['user', 'clinic', 'lab', 'doctor', 'coordinator', 'production', 'dispatch', 'designer', 'accounts', 'sales', 'customer_agent', 'admin'];
const ORG_ROLES = ['member', 'viewer', 'admin', 'owner'] as const;
const ASSIGNMENT_TYPES = ['clinic', 'lab', 'company', 'doctor', 'vendor'] as const;

type Entity = { id: string; entity_name: string; entity_type: string };

export function ProvisionMemberDialog({ orgId, onDone }: { orgId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [globalRole, setGlobalRole] = useState('user');
  const [orgRole, setOrgRole] = useState<(typeof ORG_ROLES)[number]>('member');
  const [assignmentType, setAssignmentType] = useState<(typeof ASSIGNMENT_TYPES)[number]>('clinic');
  const [entityId, setEntityId] = useState<string>('');
  const [preview, setPreview] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const { data } = await supabase
        .from('settings_entities')
        .select('id, entity_name, entity_type')
        .or(`org_id.eq.${orgId},org_id.is.null`)
        .order('entity_name');
      setEntities((data as Entity[]) ?? []);
    })();
  }, [open, orgId]);

  const options = useMemo(
    () => entities.filter((e) => (e.entity_type || '').toLowerCase() === assignmentType),
    [entities, assignmentType],
  );

  const refreshPreview = useCallback(async () => {
    const { data } = await supabase.rpc('provision_preview_access', {
      _global_role: globalRole,
      _assignment_type: entityId ? assignmentType : null,
      _assignment_value: entities.find((e) => e.id === entityId)?.entity_name ?? null,
      _assignment_entity_id: entityId || null,
    } as any);
    setPreview(typeof data === 'number' ? data : null);
  }, [globalRole, assignmentType, entityId, entities]);

  useEffect(() => { if (open) void refreshPreview(); }, [open, refreshPreview]);

  const { busy: guardBusy, stage, run } = useSubmitGuard();

  const submit = () => run(async (setStage) => {
    setStage('Checking access…');
      const res: any = await provisionOrgMember({
        data: {
          org_id: orgId,
          email: email.trim(),
          display_name: displayName.trim() || undefined,
          global_role: globalRole,
          org_role: orgRole,
          assignment_type: entityId ? assignmentType : null,
          assignment_value: entities.find((e) => e.id === entityId)?.entity_name ?? null,
          assignment_entity_id: entityId || null,
        },
      }).catch((e: any) => { toast.error(e?.message ?? 'Provisioning was refused'); throw e; });
    setStage('Creating account…');
      if (res?.awaiting_approval) {
        toast.info(res.message);
      } else if (res?.idempotent) {
        toast.info(`${email} already exists in this organisation — nothing was duplicated.`);
      } else {
        toast.success(`${email} provisioned with ${res?.projects_visible ?? 0} projects visible.`);
      }
      setOpen(false);
      setEmail(''); setDisplayName('');
      onDone();
  }).catch(() => { /* error already surfaced */ });

  const zero = preview === 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1"><UserPlus className="h-4 w-4" /> Add person</Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a person to this organisation</DialogTitle>
          <DialogDescription>
            Login, role, record assignment and membership are created together. If the result would be an empty app, it is refused.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="pm-email">Email</Label>
            <Input id="pm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="person@clinic.com" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pm-name">Name</Label>
            <Input id="pm-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Full name" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Global role</Label>
              <Select value={globalRole} onValueChange={setGlobalRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{GLOBAL_ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Organisation role</Label>
              <Select value={orgRole} onValueChange={(v) => setOrgRole(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{ORG_ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Assignment</Label>
              <Select value={assignmentType} onValueChange={(v) => { setAssignmentType(v as any); setEntityId(''); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{ASSIGNMENT_TYPES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Record</Label>
              <Select value={entityId} onValueChange={setEntityId}>
                <SelectTrigger><SelectValue placeholder="Pick a record" /></SelectTrigger>
                <SelectContent>
                  {options.length === 0
                    ? <SelectItem value="" disabled>No {assignmentType} records</SelectItem>
                    : options.map((e) => <SelectItem key={e.id} value={e.id}>{e.entity_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Alert variant={zero ? 'destructive' : 'default'}>
            <AlertDescription className="flex items-center gap-2 text-sm">
              {zero && <TriangleAlert className="h-4 w-4" />}
              Projects this person will see:{' '}
              <Badge variant={zero ? 'destructive' : 'secondary'}>{preview ?? '—'}</Badge>
              {zero && <span>— provisioning will be refused.</span>}
            </AlertDescription>
          </Alert>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={guardBusy}>Cancel</Button>
          <SubmitButton busy={guardBusy} stage={stage} onClick={submit} disabled={!email.trim() || zero}>
            Provision
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}