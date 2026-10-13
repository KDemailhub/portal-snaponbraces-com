/**
 * OrganisationDetail — one tenant, administered in place.
 *
 * Profile and Modules are editable by a platform admin (Turn A):
 *   public.update_organisation, public.set_org_module — both re-check the
 *   caller, audit-log the before/after, and keep 'settings' ungateable so
 *   Workspace Setup is always reachable.
 *
 * The remaining tabs read:
 *   organisations, org_modules, entity_users (via org_people_overview),
 *   user_assignments (via org_assignment_overview), fee_schedules,
 *   party_finance_terms, org_claim_types, audit_logs, settings_entities.
 *
 * The People tab's "Projects visible" column comes from
 * public.can_access_patient — the same function the row-level rules use — so an
 * assignment that grants nothing shows as 0 instead of being discovered by a
 * confused user.
 */
import OrgPriceListPanel from '@/components/organisations/OrgPriceListPanel';
import OrgBillingProfilePanel from '@/components/organisations/OrgBillingProfilePanel';
import OrgShopPricesPanel from '@/components/organisations/OrgShopPricesPanel';
import OrgSetupToolsPanel from '@/components/organisations/OrgSetupToolsPanel';
import CreditLedgerPanel from '@/components/organisations/CreditLedgerPanel';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Archive, Building2, Eye, TriangleAlert, UserPlus, Users, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ProvisionMemberDialog } from '@/components/organisations/ProvisionMemberDialog';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';
import NoAccessScreen from '@/components/NoAccessScreen';
import { SubmitButton } from '@/components/ui/submit-button';
import { finishProvisioning } from '@/lib/provision-org-member.functions';
import OrgProfileEditor from '@/components/organisations/OrgProfileEditor';
import OrgModulesPanel from '@/components/organisations/OrgModulesPanel';
import AssignmentEditorDialog, { type AssignmentDraft } from '@/components/organisations/AssignmentEditorDialog';
import OrgRoleDialog, { type OrgRoleTarget } from '@/components/organisations/OrgRoleDialog';
import ViewAsButton from '@/components/ViewAsButton';
import OrgRecordsCard from '@/components/organisations/OrgRecordsCard';
import OrgRetireDialog, { type RetireTarget } from '@/components/organisations/OrgRetireDialog';

type Org = { id: string; name: string; slug: string | null; kind: string; is_default: boolean; created_at: string; thumbnail_url: string | null; archived_at: string | null };
type ModuleRow = { module: string; enabled: boolean; updated_at: string | null };
type Person = {
  user_id: string; display_name: string | null; email: string | null;
  global_role: string | null; org_role: string | null; is_primary: boolean | null;
  linked_via: string | null; linked_entity_name: string | null; projects_visible: number;
};
type Assignment = {
  assignment_id: string; user_id: string; display_name: string | null; email: string | null;
  assignment_type: string; assignment_value: string | null; assignment_entity_id: string | null;
  entity_name: string | null; entity_org_id: string | null; expires_at: string | null;
  resolves_to_entity: boolean; projects_granted: number;
};
type Audit = { id: string; action: string; target_type: string; target_name: string | null; user_name: string | null; created_at: string; severity: string | null };
type Reconcile = {
  stale_invites: Array<{ invite_id: string; email: string; display_name: string | null; status: string; org_role: string; global_role: string; auth_user_id: string | null; created_at: string; last_error: string | null; has_membership: boolean; remedy: string; intentional_no_access?: boolean; no_access_reason?: string | null }>;
  roleless_accounts: Array<{ user_id: string; email: string | null; created_at: string; last_sign_in_at: string | null; reason: string }>;
  dead_assignments: Array<{ assignment_id: string; user_id: string; display_name: string | null; email: string | null; assignment_type: string; assignment_value: string | null; resolves_to_entity: boolean; reason: string }>;
};

function fmt(ts: string | null) {
  if (!ts) return '—';
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * One person, one row. A member can resolve through this tenant twice — once
 * as a direct org membership (org_id set) and once through an entity — which
 * listed them as both `owner` and `member`. Collapse to the STRONGEST org role
 * and keep every "linked via" path visible on that single row.
 */
const ORG_ROLE_RANK: Record<string, number> = { owner: 4, admin: 3, member: 2, viewer: 1 };

function collapsePeople(rows: Person[]): Array<Person & { linked_paths: string[] }> {
  const byUser = new Map<string, Person & { linked_paths: string[] }>();
  for (const r of rows) {
    const path = [r.linked_entity_name, r.linked_via].filter(Boolean).join(' · ') || (r.linked_via ?? '');
    const seen = byUser.get(r.user_id);
    if (!seen) {
      byUser.set(r.user_id, { ...r, linked_paths: path ? [path] : [] });
      continue;
    }
    if (path && !seen.linked_paths.includes(path)) seen.linked_paths.push(path);
    const rank = (v: string | null) => ORG_ROLE_RANK[v ?? ''] ?? 0;
    if (rank(r.org_role) > rank(seen.org_role)) {
      seen.org_role = r.org_role;
      seen.linked_via = r.linked_via;
      seen.linked_entity_name = r.linked_entity_name;
    }
    seen.is_primary = seen.is_primary || r.is_primary;
    seen.projects_visible = Math.max(seen.projects_visible, r.projects_visible);
  }
  return [...byUser.values()];
}

export default function OrganisationDetail() {
  const [priceTick, setPriceTick] = useState(0);
  const { id } = useParams<{ id: string }>();
  const orgId = id as string;
  const [searchParams] = useSearchParams();
  // Arriving from "New organisation" lands on People — step 2 of setup.
  const initialTab = searchParams.get('tab') || 'profile';
  const { isAdmin } = useRole();
  const { roleFor, isLeadOf, loading: orgRoleLoading } = useOrgRole();
  // Platform admin reaches every tenant; anyone else must be owner/admin of
  // THIS organisation. The database enforces the same rule independently.
  const myOrgRole = roleFor(orgId);
  const mayAdminister = isAdmin || isLeadOf(orgId);
  const mayAdministerPeople = mayAdminister;
  const navigate = useNavigate();

  const [org, setOrg] = useState<Org | null>(null);
  const [modules, setModules] = useState<ModuleRow[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [finance, setFinance] = useState<{ rates: any[]; terms: any[]; claims: any[] }>({ rates: [], terms: [], claims: [] });
  const [audit, setAudit] = useState<Audit[]>([]);
  const [recon, setRecon] = useState<Reconcile | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [assignDraft, setAssignDraft] = useState<AssignmentDraft | null>(null);
  const [roleTarget, setRoleTarget] = useState<OrgRoleTarget | null>(null);
  const [retireTarget, setRetireTarget] = useState<RetireTarget | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [o, m, p, a, rates, terms, claims, rc] = await Promise.all([
      supabase.from('organisations').select('id, name, slug, kind, is_default, created_at, thumbnail_url, archived_at, default_currency').eq('id', orgId).maybeSingle(),
      supabase.from('org_modules').select('module, enabled, updated_at').eq('org_id', orgId).order('module'),
      supabase.rpc('org_people_overview', { _org: orgId }),
      supabase.rpc('org_assignment_overview', { _org: orgId }),
      supabase.from('fee_schedules').select('id, name, layer, claim_type, currency, effective_from, effective_to, is_active').eq('org_id', orgId).order('name'),
      supabase.from('party_finance_terms').select('id, share_model, flat_percent, payout_cycle, tds_percent, is_active, party_entity_id').eq('org_id', orgId),
      supabase.from('org_claim_types').select('claim_type, is_enabled').eq('org_id', orgId).order('claim_type'),
      supabase.rpc('provision_reconcile_overview', { _org: orgId, _stale_minutes: 15 }),
    ]);

    if (o.error) toast.error(o.error.message);
    setOrg((o.data as Org) ?? null);
    setModules((m.data as ModuleRow[]) ?? []);
    if (p.error) toast.error(p.error.message);
    setPeople((p.data as Person[]) ?? []);
    if (a.error) toast.error(a.error.message);
    setAssignments((a.data as Assignment[]) ?? []);
    setFinance({ rates: rates.data ?? [], terms: terms.data ?? [], claims: claims.data ?? [] });
    setRecon((rc.data as unknown as Reconcile) ?? null);

    // Activity: audit_logs carries no organisation column. For the default
    // (platform) tenant every entry belongs to it; otherwise scope to the
    // organisation's own members.
    const memberIds = ((p.data as Person[]) ?? []).map((x) => x.user_id);
    let q = supabase.from('audit_logs').select('id, action, target_type, target_name, user_name, created_at, severity').order('created_at', { ascending: false }).limit(50);
    if (!(o.data as Org | null)?.is_default) {
      if (memberIds.length === 0) {
        setAudit([]);
        setLoading(false);
        return;
      }
      q = q.in('user_id', memberIds);
    }
    const ev = await q;
    setAudit((ev.data as Audit[]) ?? []);
    setLoading(false);
  }, [orgId]);

  useEffect(() => { void load(); }, [load]);

  // One row per person; strongest org role wins (see collapsePeople).
  const shownPeople = useMemo(() => collapsePeople(people), [people]);

  if (orgRoleLoading) return null;
  if (!mayAdminister) {
    return (
      <NoAccessScreen
        area="this organisation"
        requirement="requires being its owner or admin"
      />
    );
  }

  if (loading) {
    return (
      <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-3">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!org) {
    return (
      <div className="p-4 md:p-6 max-w-6xl mx-auto">
        <EmptyState icon={Building2} title="Organisation not found" description="This tenant does not exist or has been removed." />
      </div>
    );
  }

  const deadAssignments = assignments.filter((x) => x.projects_granted === 0);
  const ownerCount = shownPeople.filter((person) => person.org_role === 'owner').length;
  const zeroAccessCount = shownPeople.filter((person) => person.projects_visible === 0).length;
  const needsAttention =
    (recon?.stale_invites.length ?? 0) + (recon?.roleless_accounts.length ?? 0) + (recon?.dead_assignments.length ?? 0);

  // Removal power: an owner/admin may remove member and viewer memberships
  // only. Owners and admins are removed by a platform admin. Removing a
  // membership never deletes the login.
  const removablePerson = (p: Person) =>
    (p.org_role === 'member' || p.org_role === 'viewer') && p.user_id !== undefined;

  const removePerson = async (p: Person) => {
    // Assignments are separate from membership: removing a person does not
    // touch their assignments, and removing an assignment does not touch their
    // login. Both are audited with the before/after project counts.
    const { error } = await supabase.rpc('org_remove_member', {
      _org: orgId,
      _user: p.user_id,
      _reason: 'Removed from Organisation → People',
    });
    if (error) { toast.error(error.message); return; }
    toast.success(`${p.display_name || p.email || 'Member'} removed from this organisation. Their login is untouched.`);
    await load();
  };

  const removeAssignment = async (a: Assignment) => {
    const { data, error } = await supabase.rpc('remove_user_assignment', {
      _assignment_id: a.assignment_id,
      _reason: 'Removed in Organisation → Access',
    } as never);
    if (error) { toast.error(error.message); return; }
    const res = data as { projects_before?: number; projects_after?: number } | null;
    toast.success(`Assignment removed — projects visible: ${res?.projects_before ?? '?'} → ${res?.projects_after ?? '?'}`);
    await load();
  };

  const finish = async (inviteId: string) => {
    setFixing(inviteId);
    try {
      const res: any = await finishProvisioning({ data: { invite_id: inviteId } });
      toast.success(res?.idempotent ? 'Already provisioned.' : `Provisioning finished — ${res?.projects_visible ?? 0} projects visible.`);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? 'Could not finish provisioning');
    } finally {
      setFixing(null);
    }
  };

  const cancelInvite = async (inviteId: string) => {
    setFixing(inviteId);
    try {
      const { error } = await supabase.rpc('provision_cancel_invite', { _invite: inviteId });
      if (error) throw new Error(error.message);
      toast.success('Invitation cancelled.');
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? 'Could not cancel');
    } finally {
      setFixing(null);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto">
      <PageHeader
        title={org.name}
        description={<span className="capitalize">{org.kind} tenant{org.is_default ? ' · default' : ''} · created {fmt(org.created_at)}</span>}
        breadcrumbs={[{ label: 'Admin' }, { label: 'Organisations', to: '/organisations' }, { label: org.name }]}
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="capitalize">
              {isAdmin ? 'Platform admin' : `You: ${myOrgRole}`}
            </Badge>
            {!isAdmin && (
              <Badge variant="outline" className="gap-1">
                <Eye className="h-3 w-3" /> Profile & modules read-only
              </Badge>
            )}
            {mayAdministerPeople && (
              <Button asChild size="sm" className="gap-1">
                <Link to={`/organisations/${orgId}?tab=people&add=1`}>
                  <UserPlus className="h-4 w-4" /> Add person
                </Link>
              </Button>
            )}
            {isAdmin && !org.is_default && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1"
                onClick={() => setRetireTarget({ id: orgId, name: org.name, archived: !!org.archived_at })}
              >
                <Archive className="h-4 w-4" /> Retire
              </Button>
            )}
          </div>
        }
      />

      <nav aria-label="Organisation setup progress" className="mb-4 grid gap-2 rounded-md border bg-muted/30 p-3 sm:grid-cols-4">
        <Link to={`/organisations/${orgId}?tab=profile`} className="rounded-md p-2 hover:bg-background">
          <div className="text-xs text-muted-foreground">1 · Organisation</div><div className="text-sm font-medium">Profile ready</div>
        </Link>
        <Link to={`/organisations/${orgId}?tab=people`} className="rounded-md p-2 hover:bg-background">
          <div className="text-xs text-muted-foreground">2 · Owner and people</div><div className="text-sm font-medium">{ownerCount ? `${ownerCount} owner${ownerCount === 1 ? '' : 's'} · ${shownPeople.length} people` : 'Owner needed'}</div>
        </Link>
        <Link to={`/organisations/${orgId}?tab=people`} className="rounded-md p-2 hover:bg-background">
          <div className="text-xs text-muted-foreground">3 · Project visibility</div><div className="text-sm font-medium">{zeroAccessCount ? `${zeroAccessCount} need attention` : 'Everyone has access'}</div>
        </Link>
        <Link to={`/organisations/${orgId}?tab=modules`} className="rounded-md p-2 hover:bg-background">
          <div className="text-xs text-muted-foreground">4 · Modules</div><div className="text-sm font-medium">{modules.length ? `${modules.filter((module) => module.enabled).length} of ${modules.length} enabled` : 'Choose modules'}</div>
        </Link>
      </nav>

      <OrgRetireDialog
        target={retireTarget}
        onClose={() => setRetireTarget(null)}
        onDone={(mode) => {
          // A removed organisation has no detail page left to reload.
          if (mode === 'delete') navigate('/organisations');
          else void load();
        }}
      />

      <Tabs defaultValue={initialTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="access">Access</TabsTrigger>
          <TabsTrigger value="records">Records</TabsTrigger>
          <TabsTrigger value="finance">Finance</TabsTrigger>
          <TabsTrigger value="modules">Modules</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-4">
          <OrgProfileEditor
            org={org}
            canEdit={isAdmin}
            peopleCount={shownPeople.length}
            modulesEnabled={modules.filter((m) => m.enabled).length}
            modulesTotal={modules.length}
            onSaved={load}
          />
        </TabsContent>

        <TabsContent value="records" className="mt-4">
          <OrgRecordsCard orgId={orgId} canManage={isAdmin || myOrgRole === 'owner' || myOrgRole === 'admin'} />
        </TabsContent>

        <TabsContent value="people" className="mt-4">
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <CardTitle className="text-base">People</CardTitle>
                <ProvisionMemberDialog
                  orgId={orgId}
                  autoOpen={searchParams.get('add') === '1'}
                  onDone={() => void load()}
                />
              </div>
              <p className="text-sm text-muted-foreground">
                "Projects visible" is computed with the same access function the database uses. A person showing 0 can sign in but sees nothing.
              </p>
            </CardHeader>
            <CardContent>
              {shownPeople.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No one is linked to this organisation"
                  description="Membership records do not exist yet, so nobody resolves through this tenant. Linking people arrives with provisioning in a later step."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Person</TableHead>
                      <TableHead>Global role</TableHead>
                      <TableHead>Org role</TableHead>
                      <TableHead>Primary</TableHead>
                      <TableHead>Linked via</TableHead>
                      <TableHead className="text-right">Projects visible</TableHead>
                      <TableHead className="text-right">Manage</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shownPeople.map((x) => (
                      <TableRow key={x.user_id}>
                        <TableCell>
                          <Link to={`/people/${x.user_id}`} className="font-medium hover:underline">{x.display_name || x.email || x.user_id.slice(0, 8)}</Link>
                          {x.email && <div className="text-xs text-muted-foreground">{x.email}</div>}
                        </TableCell>
                        <TableCell><Link to={`/people/${x.user_id}`} title="Open role and permissions">{x.global_role ? <Badge variant="secondary">{x.global_role}</Badge> : <Badge variant="outline">none</Badge>}</Link></TableCell>
                        <TableCell>{x.org_role || '—'}</TableCell>
                        <TableCell>{x.is_primary ? 'Yes' : 'No'}</TableCell>
                        <TableCell className="text-sm">
                          {x.linked_entity_name || '—'}
                          <div className="text-xs text-muted-foreground">{x.linked_paths.length > 1 ? x.linked_paths.join(' + ') : x.linked_via}</div>
                        </TableCell>
                        <TableCell className="text-right">
                          {x.projects_visible === 0 ? (
                            <Badge variant="destructive" className="gap-1"><TriangleAlert className="h-3 w-3" />0</Badge>
                          ) : (
                            <span className="font-medium">{x.projects_visible}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                          <ViewAsButton
                            variant="icon"
                            userId={x.user_id}
                            label={x.display_name || x.email}
                            globalRole={x.global_role}
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const existing = assignments.find((a) => a.user_id === x.user_id);
                              setAssignDraft({
                                assignment_id: existing?.assignment_id ?? null,
                                user_id: x.user_id,
                                person_label: x.display_name || x.email || x.user_id.slice(0, 8),
                                assignment_type: existing?.assignment_type ?? null,
                                assignment_entity_id: existing?.assignment_entity_id ?? null,
                                expires_at: existing?.expires_at ?? null,
                              });
                            }}
                          >
                            Access
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRoleTarget({
                              user_id: x.user_id,
                              label: x.display_name || x.email || x.user_id.slice(0, 8),
                              org_role: x.org_role,
                              global_role: x.global_role,
                            })}
                          >
                            Role
                          </Button>
                          {removablePerson(x) ? (
                            <SubmitButton
                              size="sm"
                              variant="outline"
                              onClick={() => removePerson(x)}
                            >
                              Remove
                            </SubmitButton>
                          ) : (
                            <SubmitButton
                              size="sm"
                              variant="outline"
                              notPermitted
                              notPermittedReason={`${x.org_role || 'This'} memberships are removed by a platform admin`}
                            >
                              Remove
                            </SubmitButton>
                          )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="access" className="mt-4">
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <CardTitle className="text-base">Access</CardTitle>
                {shownPeople.length > 0 && (
                  <Button
                    size="sm"
                    onClick={() => setAssignDraft({
                      assignment_id: null,
                      user_id: shownPeople[0]!.user_id,
                      person_label: shownPeople[0]!.display_name || shownPeople[0]!.email || 'Person',
                    })}
                  >
                    Add assignment
                  </Button>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                Assignments that back this organisation. Editing one changes what that person sees immediately — the "projects granted" number is recomputed from the same access function the database uses. {deadAssignments.length > 0 && `${deadAssignments.length} grant no projects at all.`}
              </p>
            </CardHeader>
            <CardContent>
              {assignments.length === 0 ? (
                <EmptyState icon={Users} title="No assignments" description="Nothing is assigned against this organisation's records." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Person</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Target</TableHead>
                      <TableHead>Resolves</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead className="text-right">Projects granted</TableHead>
                      <TableHead className="text-right">Edit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {assignments.map((x) => (
                      <TableRow key={x.assignment_id}>
                        <TableCell>{x.display_name || x.email || x.user_id.slice(0, 8)}</TableCell>
                        <TableCell className="capitalize">{x.assignment_type}</TableCell>
                        <TableCell className="text-sm">{x.entity_name || x.assignment_value || '—'}</TableCell>
                        <TableCell>
                          {x.resolves_to_entity
                            ? <Badge variant="secondary">record</Badge>
                            : <Badge variant="outline" className="gap-1"><TriangleAlert className="h-3 w-3" />name only</Badge>}
                        </TableCell>
                        <TableCell className="text-sm">{fmt(x.expires_at)}</TableCell>
                        <TableCell className="text-right">
                          {x.projects_granted === 0 ? (
                            <Badge variant="destructive" className="gap-1"><TriangleAlert className="h-3 w-3" />0</Badge>
                          ) : (
                            <span className="font-medium">{x.projects_granted}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setAssignDraft({
                                assignment_id: x.assignment_id,
                                user_id: x.user_id,
                                person_label: x.display_name || x.email || x.user_id.slice(0, 8),
                                assignment_type: x.assignment_type,
                                assignment_entity_id: x.assignment_entity_id,
                                expires_at: x.expires_at,
                              })}
                            >
                              Edit
                            </Button>
                            <SubmitButton size="sm" variant="outline" onClick={() => removeAssignment(x)}>Remove</SubmitButton>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="finance" className="mt-4 space-y-4">
          <OrgBillingProfilePanel orgId={orgId} canEdit={mayAdminister} onSaved={() => { setPriceTick((t) => t + 1); load?.(); }} />
          <OrgPriceListPanel key={`pp-${priceTick}`} orgId={orgId} currency={(org as any)?.default_currency || 'USD'} canEdit={mayAdminister} />
          <OrgShopPricesPanel key={`sp-${priceTick}`} orgId={orgId} />
          <OrgSetupToolsPanel orgId={orgId} onChanged={() => setPriceTick((t) => t + 1)} />
          <CreditLedgerPanel />
          <Card>
            <CardHeader><CardTitle className="text-base">Rate cards</CardTitle></CardHeader>
            <CardContent>
              {finance.rates.length === 0 ? <p className="text-sm text-muted-foreground">No rate cards for this organisation.</p> : (
                <Table>
                  <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Layer</TableHead><TableHead>Claim type</TableHead><TableHead>Currency</TableHead><TableHead>Active</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {finance.rates.map((r: any) => (
                      <TableRow key={r.id}>
                        <TableCell>{r.name}</TableCell>
                        <TableCell>{r.layer}</TableCell>
                        <TableCell>{r.claim_type || '—'}</TableCell>
                        <TableCell>{r.currency}</TableCell>
                        <TableCell>{r.is_active ? 'Yes' : 'No'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Settlement terms</CardTitle></CardHeader>
            <CardContent>
              {finance.terms.length === 0 ? <p className="text-sm text-muted-foreground">No settlement terms recorded.</p> : (
                <Table>
                  <TableHeader><TableRow><TableHead>Share model</TableHead><TableHead>Percent</TableHead><TableHead>Payout cycle</TableHead><TableHead>TDS %</TableHead><TableHead>Active</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {finance.terms.map((t: any) => (
                      <TableRow key={t.id}>
                        <TableCell>{t.share_model || '—'}</TableCell>
                        <TableCell>{t.flat_percent ?? '—'}</TableCell>
                        <TableCell>{t.payout_cycle || '—'}</TableCell>
                        <TableCell>{t.tds_percent ?? '—'}</TableCell>
                        <TableCell>{t.is_active ? 'Yes' : 'No'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Claim types</CardTitle>
              <p className="text-sm text-muted-foreground">
                Configuration inside the Finance module. If Finance is disabled these are hidden without being changed, so re-enabling restores them exactly.
              </p>
            </CardHeader>
            <CardContent>
              {finance.claims.length === 0 ? <p className="text-sm text-muted-foreground">No claim types configured.</p> : (
                <div className="flex flex-wrap gap-2">
                  {finance.claims.map((c: any) => (
                    <Badge key={c.claim_type} variant={c.is_enabled ? 'secondary' : 'outline'}>{c.claim_type}</Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="modules" className="mt-4">
          <OrgModulesPanel
            orgId={orgId}
            orgName={org.name}
            modules={modules}
            canToggle={isAdmin}
            fmt={fmt}
            onChanged={load}
          />
        </TabsContent>

        <TabsContent value="activity" className="mt-4">
          <Card className="mb-4">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">Needs attention</CardTitle>
                {needsAttention > 0
                  ? <Badge variant="destructive">{needsAttention}</Badge>
                  : <Badge variant="secondary">clear</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">
                Half-finished provisioning, accounts with no role, and assignments that grant nothing. Nothing here is fixed automatically — you decide.
              </p>
            </CardHeader>
            <CardContent className="space-y-6">
              <div>
                <div className="text-sm font-medium mb-2">Stalled invitations</div>
                {(recon?.stale_invites.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">None.</p>
                ) : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Status</TableHead><TableHead>Login</TableHead><TableHead>Started</TableHead><TableHead>Last error</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {recon!.stale_invites.map((i) => (
                        <TableRow key={i.invite_id}>
                          <TableCell>
                            <div className="font-medium">{i.display_name || i.email}</div>
                            <div className="text-xs text-muted-foreground">{i.global_role} · {i.org_role}</div>
                          </TableCell>
                          <TableCell>
                            {i.intentional_no_access ? (
                              <Badge variant="destructive">created with no access yet</Badge>
                            ) : (
                              <Badge variant="outline">{i.status.replace(/_/g, ' ')}</Badge>
                            )}
                          </TableCell>
                          <TableCell>{i.auth_user_id ? <Badge variant="secondary">exists</Badge> : <Badge variant="outline">none</Badge>}</TableCell>
                          <TableCell className="text-sm">{fmt(i.created_at)}</TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-[18rem] truncate">{i.no_access_reason || i.last_error || '—'}</TableCell>
                          <TableCell className="text-right">
                            {i.remedy === 'finish' && (
                              <Button size="sm" className="gap-1" disabled={fixing === i.invite_id} onClick={() => void finish(i.invite_id)}>
                                <Wrench className="h-3 w-3" /> Finish provisioning
                              </Button>
                            )}
                            {i.remedy === 'cancel' && (
                              <Button size="sm" variant="outline" disabled={fixing === i.invite_id} onClick={() => void cancelInvite(i.invite_id)}>
                                Cancel invite
                              </Button>
                            )}
                            {i.remedy === 'approve' && <Badge variant="outline">awaiting platform admin</Badge>}
                            {i.remedy === 'parked' && (
                              <div className="flex items-center justify-end gap-1">
                                <Button size="sm" className="gap-1" disabled={fixing === i.invite_id} onClick={() => void finish(i.invite_id)}>
                                  <Wrench className="h-3 w-3" /> Finish now
                                </Button>
                                <Button size="sm" variant="outline" disabled={fixing === i.invite_id} onClick={() => void cancelInvite(i.invite_id)}>
                                  Cancel
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>

              <div>
                <div className="text-sm font-medium mb-2">Accounts with no role</div>
                {(recon?.roleless_accounts.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">None.</p>
                ) : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Email</TableHead><TableHead>Created</TableHead><TableHead>Last sign-in</TableHead><TableHead>Why it is flagged</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {recon!.roleless_accounts.map((r) => (
                        <TableRow key={r.user_id}>
                          <TableCell className="text-sm">{r.email || r.user_id.slice(0, 8)}</TableCell>
                          <TableCell className="text-sm">{fmt(r.created_at)}</TableCell>
                          <TableCell className="text-sm">{fmt(r.last_sign_in_at)}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{r.reason}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>

              <div>
                <div className="text-sm font-medium mb-2">Assignments granting nothing</div>
                {(recon?.dead_assignments.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">None.</p>
                ) : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Assignment</TableHead><TableHead>Why it is dead</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {recon!.dead_assignments.map((d) => (
                        <TableRow key={d.assignment_id}>
                          <TableCell className="text-sm">{d.display_name || d.email || d.user_id.slice(0, 8)}</TableCell>
                          <TableCell className="text-sm capitalize">{d.assignment_type}: {d.assignment_value || '—'}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{d.reason}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Recent activity</CardTitle></CardHeader>
            <CardContent>
              {audit.length === 0 ? <p className="text-sm text-muted-foreground">No recent audit entries for this organisation.</p> : (
                <Table>
                  <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Action</TableHead><TableHead>Target</TableHead><TableHead>By</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {audit.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="text-sm">{fmt(e.created_at)}</TableCell>
                        <TableCell className="text-sm">{e.action}</TableCell>
                        <TableCell className="text-sm">{e.target_name || e.target_type}</TableCell>
                        <TableCell className="text-sm">{e.user_name || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AssignmentEditorDialog
        orgId={orgId}
        draft={assignDraft}
        people={shownPeople.map((p) => ({ user_id: p.user_id, label: p.display_name || p.email || p.user_id.slice(0, 8) }))}
        onClose={() => setAssignDraft(null)}
        onSaved={() => void load()}
      />
      {roleTarget && (
        <OrgRoleDialog
          orgId={orgId}
          target={roleTarget}
          isPlatformAdmin={isAdmin}
          onClose={() => setRoleTarget(null)}
          onSaved={() => void load()}
        />
      )}
    </div>
  );
}
