/**
 * "Add a person" — one screen for the whole job: login, global role,
 * organisation role, record assignment, Circle membership.
 *
 * The live "projects they will see" figure is the same number the database
 * refuses to commit on when it reaches zero. This screen makes the existing
 * rules visible; it does not soften any of them:
 *
 *  - the zero-access guard is untouched. Provision stays refused at 0.
 *  - "Create with no access yet" does NOT provision. It parks a recorded
 *    entry (public.provision_park_no_access) that shows on the reconciliation
 *    list with its reason, so it can never pass as a normal add.
 *  - creating a missing record is a SECOND, separate click. Submitting the
 *    form never creates a record as a side effect, and a brand-new record has
 *    no projects, so it can never be used to satisfy the guard.
 *  - Circle membership is offered because it is part of setting someone up.
 *    Its effective project count is still decided by the shared database
 *    access function, never by a separate UI assumption.
 *
 * Scope for an organisation owner/admin (not a platform admin): their own
 * organisation only, their own organisation's records only, and any elevated
 * combination is parked for platform-admin approval by the database.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { provisionOrgMember } from '@/lib/provision-org-member.functions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { KindTag } from '@/components/ui/kind-tag';
import { Plus, ShieldAlert, TriangleAlert, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';
import RolePermissionSummary from '@/components/RolePermissionSummary';
import {
  PROVISIONABLE_ROLE_KEYS,
  RECORD_KIND_ROLE_EXPLANATION,
  roleDefinition,
} from '@/lib/role-vocabulary';
import { templatesForOrgKind, roleAllowedForOrgKind, isClientOrgKind } from '@/lib/role-templates';

const ORG_ROLES = ['viewer', 'member', 'admin', 'owner'] as const;
const ASSIGNMENT_TYPES = ['clinic', 'lab', 'company', 'doctor', 'vendor'] as const;
const ORG_ROLE_RANK: Record<string, number> = { viewer: 1, member: 2, admin: 3, owner: 4 };

type Entity = { id: string; entity_name: string; entity_type: string };
type Circle = { id: string; name: string };
type CustomRole = { key: string; label: string; base_role: string };

const NO_JOB_ROLE = '__none__';

export function ProvisionMemberDialog({
  orgId,
  onDone,
  autoOpen = false,
  presetEntity = null,
  triggerLabel = 'Add person',
}: {
  orgId: string;
  onDone: () => void;
  autoOpen?: boolean;
  /**
   * "Give this record a login": the record is pre-filled and locked, so a
   * second look-alike record can never be created by mistake on this path.
   */
  presetEntity?: { id: string; type: string; name: string } | null;
  triggerLabel?: string;
}) {
  const { isAdmin } = useRole();
  // An organisation owner/admin may add records inside their OWN organisation.
  // Deleting one stays a platform-admin decision (it cascades rate cards and
  // settlement terms), and the organisation is stamped by the database.
  const { isLeadOf } = useOrgRole();
  const canCreateRecord = isAdmin || isLeadOf(orgId);
  // Arriving from a deep link (…?tab=people&add=1) opens this ONCE. The flag is
  // consumed on first render so closing the dialog does not reopen it.
  const [open, setOpen] = useState(autoOpen);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [globalRole, setGlobalRole] = useState('user');
  const [orgRole, setOrgRole] = useState<(typeof ORG_ROLES)[number]>('member');
  const presetType = (presetEntity?.type ?? '').toLowerCase() as (typeof ASSIGNMENT_TYPES)[number];
  const locked = !!presetEntity && ASSIGNMENT_TYPES.includes(presetType);
  const [assignmentType, setAssignmentType] = useState<(typeof ASSIGNMENT_TYPES)[number]>(
    locked ? presetType : 'clinic',
  );
  const [entityId, setEntityId] = useState<string>(locked ? presetEntity!.id : '');
  const [circleId, setCircleId] = useState<string>('');
  const [preview, setPreview] = useState<number | null>(null);
  const [showCreateRecord, setShowCreateRecord] = useState(false);
  const [newRecordName, setNewRecordName] = useState('');
  const [orgRoleCap, setOrgRoleCap] = useState<string>('owner');
  // "What they do" (job role) is separate from "where they belong" (record /
  // organisation). Only a platform admin may assign one: the database rule on
  // user_custom_roles is admin-managed, so offering it to anyone else would be
  // a button that gets refused.
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [customRolesFailed, setCustomRolesFailed] = useState(false);
  const [jobRole, setJobRole] = useState<string>(NO_JOB_ROLE);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [orgKind, setOrgKind] = useState<string | null>(null);
  const [templateKey, setTemplateKey] = useState<string>('');

  const load = useCallback(async () => {
    const [e, c, o] = await Promise.all([
      supabase
        .from('settings_entities')
        .select('id, entity_name, entity_type')
        .eq('org_id', orgId)
        .eq('is_deleted', false)
        .order('entity_name'),
      supabase.from('circles').select('id, name').eq('org_id', orgId).eq('is_deleted', false).order('name'),
      supabase.from('organisations').select('kind').eq('id', orgId).maybeSingle(),
    ]);
    setOrgKind((o.data as { kind?: string } | null)?.kind ?? null);
    setEntities((e.data as Entity[]) ?? []);
    setCircles((c.data as Circle[]) ?? []);
  }, [orgId]);

  useEffect(() => { if (open) void load(); }, [open, load]);

  // The cap comes from the database, so the screen can never offer an
  // organisation role the rules would not allow for that global role.
  useEffect(() => {
    if (!open) return;
    void (async () => {
      const { data } = await supabase.rpc('org_role_cap', { _global_role: globalRole } as never);
      setOrgRoleCap(typeof data === 'string' ? data : 'owner');
    })();
  }, [open, globalRole]);

  useEffect(() => {
    const cap = ORG_ROLE_RANK[orgRoleCap] ?? 4;
    if ((ORG_ROLE_RANK[orgRole] ?? 1) > cap) {
      setOrgRole((ORG_ROLES.find((r) => ORG_ROLE_RANK[r] === cap) ?? 'viewer'));
    }
  }, [orgRoleCap, orgRole]);

  const options = useMemo(
    () => entities.filter((e) => (e.entity_type || '').toLowerCase() === assignmentType),
    [entities, assignmentType],
  );
  const chosenEntity = entities.find((e) => e.id === entityId) ?? null;

  const refreshPreview = useCallback(async () => {
    const { data } = await supabase.rpc('provision_preview_access', {
      _global_role: globalRole,
      _assignment_type: entityId ? assignmentType : null,
      _assignment_value: chosenEntity?.entity_name ?? null,
      _assignment_entity_id: entityId || null,
    } as never);
    setPreview(typeof data === 'number' ? data : null);
  }, [globalRole, assignmentType, entityId, chosenEntity]);

  useEffect(() => { if (open) void refreshPreview(); }, [open, refreshPreview]);

  // Job roles, only for a platform admin.
  useEffect(() => {
    if (!open || !isAdmin) return;
    let live = true;
    void (async () => {
      const { data, error } = await supabase.from('custom_roles').select('key, label, base_role').order('label');
      if (!live) return;
      if (error) { setCustomRolesFailed(true); return; }
      setCustomRolesFailed(false);
      setCustomRoles((data ?? []) as CustomRole[]);
    })();
    return () => { live = false; };
  }, [open, isAdmin]);

  // The role whose grid switches will actually apply: the job role when one is
  // chosen, otherwise the base role. Same rule the database uses.
  const gridRole = jobRole === NO_JOB_ROLE ? globalRole : jobRole;

  // Pages the person could open, read from the same grid rows the app reads.
  useEffect(() => {
    if (!open) return;
    let live = true;
    setPageCount(null);
    void (async () => {
      if (gridRole === 'admin') { if (live) setPageCount(null); return; }
      const [permsRes, grantsRes] = await Promise.all([
        supabase.from('permissions').select('id').eq('module', 'route').eq('action', 'open'),
        supabase.from('role_permissions').select('permission_id').eq('role', gridRole).eq('scope', 'global'),
      ]);
      if (!live) return;
      if (permsRes.error || grantsRes.error) { setPageCount(null); return; }
      const routeIds = new Set((permsRes.data ?? []).map((r) => r.id));
      setPageCount((grantsRes.data ?? []).filter((g) => routeIds.has(g.permission_id)).length);
    })();
    return () => { live = false; };
  }, [open, gridRole]);


  const { busy: guardBusy, stage, run } = useSubmitGuard();
  const parkGuard = useSubmitGuard();
  const createGuard = useSubmitGuard();

  const reset = () => {
    setEmail(''); setDisplayName(''); setEntityId(locked ? presetEntity!.id : ''); setCircleId('');
    setShowCreateRecord(false); setNewRecordName(''); setJobRole(NO_JOB_ROLE); setTemplateKey('');
  };

  const needsApproval = !isAdmin && (orgRole === 'owner' || orgRole === 'admin' || globalRole === 'admin');

  // A deliberate, separate click. Never triggered by submitting the form.
  const createRecord = () =>
    createGuard.run(async () => {
      const name = newRecordName.trim();
      if (!name) return;
      // The id is generated here rather than read back: the read rule resolves
      // through a function that cannot see a row inside its own insert
      // statement, so asking for it back would be refused for an org owner.
      const id = crypto.randomUUID();
      const row: Entity = { id, entity_name: name, entity_type: assignmentType };
      const { error } = await supabase
        .from('settings_entities')
        .insert({ id, entity_name: name, entity_type: assignmentType, org_id: orgId });
      if (error) { toast.error(error.message); return; }
      // Same auto-Circle every record gets, so shared tools/documents work at once.
      const { error: cErr } = await supabase.rpc('ensure_entity_circle', { p_entity_id: id });
      if (cErr) toast.error(`Record created, but its Circle was not set up: ${cErr.message}`);
      setEntities((prev) => [...prev, row]);
      setEntityId(id);
      setShowCreateRecord(false);
      setNewRecordName('');
      toast.success(`${assignmentType} "${name}" created. It has no projects yet, so it grants nothing on its own.`);
    }).catch(() => { /* surfaced */ });

  // The job role is recorded after the login exists. It never widens the data
  // the person can reach — that stays capped at their base role.
  const assignJobRole = async (userId: string) => {
    if (!isAdmin || jobRole === NO_JOB_ROLE) return;
    const { error } = await supabase
      .from('user_custom_roles')
      .upsert({ user_id: userId, role_key: jobRole }, { onConflict: 'user_id' });
    if (error) toast.error(`Person added, but the job role was not saved: ${error.message}`);
  };

  const joinCircle = async (userId: string) => {
    if (!circleId) return;
    const { error } = await supabase
      .from('circle_members')
      .insert({ circle_id: circleId, member_type: 'user', member_id: userId });
    if (error) toast.error(`Person added, but joining the Circle failed: ${error.message}`);
  };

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
        assignment_value: chosenEntity?.entity_name ?? null,
        assignment_entity_id: entityId || null,
      },
    }).catch((e: any) => { toast.error(e?.message ?? 'Provisioning was refused'); throw e; });
    setStage('Creating account…');
    if (res?.awaiting_approval) {
      toast.info(res.message);
    } else if (res?.idempotent) {
      toast.info(`${email} already exists in this organisation — nothing was duplicated.`);
    } else {
      if (res?.user_id) {
        setStage('Saving job role…');
        await assignJobRole(res.user_id as string);
        setStage('Joining Circle…');
        await joinCircle(res.user_id as string);
      }
      toast.success(`${email} provisioned with ${res?.projects_visible ?? 0} projects visible.`);
    }
    setOpen(false);
    reset();
    onDone();
  }).catch(() => { /* error already surfaced */ });

  // Recorded as a park, never as a normal add: no login, no role, no assignment.
  const parkNoAccess = () =>
    parkGuard.run(async () => {
      const { error } = await supabase.rpc('provision_park_no_access', {
        _org: orgId,
        _email: email.trim(),
        _display_name: displayName.trim() || null,
        _global_role: globalRole,
        _org_role: orgRole,
        _assignment_type: entityId ? assignmentType : null,
        _assignment_value: chosenEntity?.entity_name ?? null,
        _assignment_entity_id: entityId || null,
        _reason: chosenEntity
          ? `Created with no access yet — ${assignmentType} "${chosenEntity.entity_name}" has no projects`
          : 'Created with no access yet — no record assignment chosen',
      } as never);
      if (error) { toast.error(error.message); return; }
      toast.success('Recorded as “created with no access yet”. No login was created. It is on the reconciliation list until you finish it.');
      setOpen(false);
      reset();
      onDone();
    }).catch(() => { /* surfaced */ });

  const zero = preview === 0;
  const capRank = ORG_ROLE_RANK[orgRoleCap] ?? 4;

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        <Button size="sm" variant={locked ? 'outline' : 'default'} className="gap-1">
          <UserPlus className="h-4 w-4" /> {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a person to this organisation</DialogTitle>
          <DialogDescription>
            Login, role, record assignment and Circle membership in one place. If the result would be an empty app, it is refused.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          {/* 1 — Person */}
          <div className="grid gap-3">
            <div className="text-xs font-semibold uppercase text-muted-foreground">1 · Person</div>
            <div className="grid gap-1.5">
              <Label htmlFor="pm-email">Email</Label>
              <Input id="pm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="person@clinic.com" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pm-name">Name</Label>
              <Input id="pm-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Full name" />
            </div>
          </div>

          <Separator />

          {/* 2 — What they do */}
          <div className="grid gap-3">
            <div className="text-xs font-semibold uppercase text-muted-foreground">2 · What they do</div>
            <p className="text-xs text-muted-foreground">
              This decides what this person may do in the app. It is separate from step 3, which says which
              clinic, lab, company, doctor or vendor they belong to.
            </p>
            <div className="grid gap-1.5">
              <Label>Start from a template</Label>
              <div className="grid grid-cols-2 gap-2">
                {templatesForOrgKind(orgKind).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => { setTemplateKey(t.key); setGlobalRole(t.globalRole); setOrgRole(t.orgRole); }}
                    className={`rounded-md border p-2 text-left transition-colors ${templateKey === t.key ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'}`}
                  >
                    <div className="text-sm font-medium">{t.label}</div>
                    <div className="text-[11px] text-muted-foreground">{t.description}</div>
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {isClientOrgKind(orgKind)
                  ? 'This is a client organisation, so internal team roles are not offered.'
                  : 'Templates fill in the two roles below; you can still adjust them.'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Base role</Label>
                <SearchableSelect
                  value={globalRole}
                  onValueChange={(v) => { setGlobalRole(v); setTemplateKey(''); }}
                  options={PROVISIONABLE_ROLE_KEYS.filter((r) => roleAllowedForOrgKind(r, orgKind)).map((r) => ({
                    value: r,
                     label: roleDefinition(r)?.label ?? r,
                     hint: !isAdmin && r === 'admin' ? 'needs approval' : roleDefinition(r)?.description,
                  }))}
                  placeholder="Pick a role"
                  aria-label="Global role"
                />
                <RolePermissionSummary role={globalRole} />
              </div>
              <div className="grid gap-1.5">
                <Label>Organisation role</Label>
                <Select value={orgRole} onValueChange={(v) => setOrgRole(v as (typeof ORG_ROLES)[number])}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ORG_ROLES.map((r) => (
                      <SelectItem key={r} value={r} disabled={(ORG_ROLE_RANK[r] ?? 1) > capRank}>
                        {r}{(ORG_ROLE_RANK[r] ?? 1) > capRank ? ` — not available for ${globalRole}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">Capped at <strong>{orgRoleCap}</strong> for a {globalRole}.</p>
              </div>
            </div>

            {isAdmin && (
              <div className="grid gap-1.5">
                <Label>Job role (optional)</Label>
                <Select value={jobRole} onValueChange={setJobRole}>
                  <SelectTrigger aria-label="Job role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_JOB_ROLE}>Base role only ({globalRole})</SelectItem>
                    {customRoles.map((r) => (
                      <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {customRolesFailed ? (
                  <p className="text-[11px] text-destructive">
                    Job roles could not be loaded, so only the base role can be chosen right now.
                  </p>
                ) : customRoles.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    No job roles exist yet. You can create one under Roles &amp; Permissions.
                  </p>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    A job role replaces the base role’s switches. It never widens the records they can reach —
                    that stays at the base role.
                  </p>
                )}
              </div>
            )}

            <div className="rounded-md border bg-muted/40 p-3 space-y-1">
              <p className="text-xs font-medium">With these choices, this person could:</p>
              <p className="text-xs">
                {gridRole === 'admin'
                  ? 'open every page (platform administrator)'
                  : pageCount === null
                    ? 'Counting pages…'
                    : `open ${pageCount} page${pageCount === 1 ? '' : 's'}`}
              </p>
              <RolePermissionSummary role={gridRole} />
            </div>
            {needsApproval && (
              <Alert>
                <AlertDescription className="flex items-start gap-2 text-xs">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5" />
                  This combination grants elevated rights. It will be parked for platform-admin approval instead of being created now.
                </AlertDescription>
              </Alert>
            )}
          </div>

          <Separator />

          {/* 3 — Record */}
          <div className="grid gap-3">
            <div className="text-xs font-semibold uppercase text-muted-foreground">3 · Where they belong</div>
            <p className="text-xs text-muted-foreground">{RECORD_KIND_ROLE_EXPLANATION}</p>
            {locked ? (
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-2.5 text-sm">
                <span className="truncate">{presetEntity!.name}</span>
                <KindTag kind="record" subtype={presetEntity!.type} />
                <span className="ml-auto text-[11px] text-muted-foreground">
                  Fixed — you started from this record
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label>Kind</Label>
                  <Select value={assignmentType} onValueChange={(v) => { setAssignmentType(v as (typeof ASSIGNMENT_TYPES)[number]); setEntityId(''); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{ASSIGNMENT_TYPES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label>Record</Label>
                  <SearchableSelect
                    value={entityId}
                    onValueChange={setEntityId}
                    options={options.map((e) => ({ value: e.id, label: e.entity_name }))}
                    placeholder={options.length ? 'Search records' : `No ${assignmentType} records`}
                    emptyText={`No ${assignmentType} matches that.`}
                    aria-label="Record"
                  />
                </div>
              </div>
            )}

            {/* Platform admins, and owners/admins of THIS organisation, may add a
                record here. Anyone else is told what to ask for rather than shown a
                button that would be refused. */}
            {locked ? null : !canCreateRecord ? (
              <p className="text-[11px] text-muted-foreground">
                Can’t find the {assignmentType}? Ask an organisation owner or platform admin to add it.
              </p>
            ) : !showCreateRecord ? (
              <button
                type="button"
                className="justify-self-start text-xs text-primary underline-offset-2 hover:underline"
                onClick={() => setShowCreateRecord(true)}
              >
                Can’t find the {assignmentType}? Create it
              </button>
            ) : (
              <div className="rounded-md border p-3 space-y-2">
                <Label className="text-xs">New {assignmentType} name</Label>
                <div className="flex gap-2">
                  <Input value={newRecordName} onChange={(e) => setNewRecordName(e.target.value)} placeholder={`e.g. Northgate ${assignmentType}`} />
                  <SubmitButton
                    busy={createGuard.busy}
                    stage={createGuard.stage}
                    size="sm"
                    disabled={!newRecordName.trim()}
                    onClick={createRecord}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" /> Create
                  </SubmitButton>
                  <Button variant="ghost" size="sm" onClick={() => { setShowCreateRecord(false); setNewRecordName(''); }}>Cancel</Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  A separate, deliberate step — submitting this form never creates a record. A new record has no projects yet,
                  so it does not satisfy the access check on its own.
                </p>
              </div>
            )}
          </div>

          <Separator />

          {/* 4 — Circle */}
          <div className="grid gap-1.5">
            <div className="text-xs font-semibold uppercase text-muted-foreground">4 · Circle (optional)</div>
            <SearchableSelect
              value={circleId}
              onValueChange={setCircleId}
              options={circles.map((c) => ({ value: c.id, label: c.name }))}
              placeholder={circles.length ? 'Search Circles' : 'No Circles in this organisation'}
              emptyText="No Circle matches that."
              aria-label="Circle"
            />
            <p className="text-[11px] text-muted-foreground">
              A Circle shares its tools, documents and projects with its members. The projects figure below is the final access check.
            </p>
          </div>

          <Alert variant={zero ? 'destructive' : 'default'}>
            <AlertDescription className="flex flex-wrap items-center gap-2 text-sm">
              {zero && <TriangleAlert className="h-4 w-4" />}
              Projects this person will see:{' '}
              <Badge variant={zero ? 'destructive' : 'secondary'}>{preview ?? '—'}</Badge>
              {zero && <span>— provisioning will be refused.</span>}
            </AlertDescription>
          </Alert>

          {zero && (
            <div className="rounded-md border p-3 space-y-2">
              <div className="text-sm font-medium">Set them up anyway, on the record?</div>
              <p className="text-xs text-muted-foreground">
                No login is created. The entry is recorded as “created with no access yet”, with the reason, and appears on the
                reconciliation list in Activity until it is finished or cancelled. It does not count as a normal add.
              </p>
              <SubmitButton
                busy={parkGuard.busy}
                stage={parkGuard.stage}
                variant="outline"
                size="sm"
                disabled={!email.trim()}
                onClick={parkNoAccess}
              >
                Create with no access yet
              </SubmitButton>
            </div>
          )}

          {/* Before you finish — the whole outcome in plain words, so nobody
              has to infer it from four separate controls. */}
          <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
            <div className="text-sm font-medium">Before you finish</div>
            <p>
              A login is created for <span className="font-medium">{email.trim() || 'the email above'}</span>
              {displayName.trim() ? ` (${displayName.trim()})` : ''}, as{' '}
              <span className="font-medium">{orgRole}</span> of this organisation, with the{' '}
              <span className="font-medium">{globalRole}</span> base role in the app
              {jobRole !== NO_JOB_ROLE
                ? <> and the job role <span className="font-medium">{customRoles.find((r) => r.key === jobRole)?.label ?? jobRole}</span></>
                : null}.
            </p>
            <p>
              {chosenEntity ? (
                <>
                  Their work is filed under <span className="font-medium">{chosenEntity.entity_name}</span> ({chosenEntity.entity_type}),
                  which shows them <span className="font-medium">{preview ?? '—'}</span>{' '}
                  {preview === 1 ? 'project' : 'projects'} today.
                </>
              ) : (
                <>No record chosen yet — without one they will see nothing.</>
              )}
            </p>
            <p className="text-muted-foreground">
              {circleId
                ? 'They also join the chosen Circle. Any projects shared with that Circle count toward what they can see.'
                : 'No Circle chosen. You can add them to one later.'}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={guardBusy}>Cancel</Button>
          <SubmitButton busy={guardBusy} stage={stage} onClick={submit} disabled={!email.trim() || zero}>
            Create this person
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
