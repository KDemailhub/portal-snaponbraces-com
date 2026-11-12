import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole, type AppRole } from '@/hooks/useRole';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ReadFailure } from '@/components/ui/read-failure';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Eye, Link2, Monitor, ShieldCheck, TriangleAlert, Users } from 'lucide-react';
import { countUserDevices } from '@/lib/device-sessions.functions';
import AssignmentEditorDialog, { type AssignmentDraft } from '@/components/organisations/AssignmentEditorDialog';
import OrgRoleDialog, { type OrgRoleTarget } from '@/components/organisations/OrgRoleDialog';
import PermissionMatrixDialog from '@/components/PermissionMatrixDialog';
import RolePermissionSummary from '@/components/RolePermissionSummary';
import CustomRoleDialog from '@/components/access/CustomRoleDialog';
import EffectiveAccessCard from '@/components/access/EffectiveAccessCard';
import RolesEditorDialog from '@/components/team/RolesEditorDialog';

type Profile = { user_id: string; display_name: string | null; created_at: string };
type Membership = { org_id: string; role: string; organisations: { name: string } | null };
type Assignment = {
  id: string; assignment_type: string; assignment_entity_id: string | null; assignment_value: string | null;
  expires_at: string | null; is_primary: boolean | null;
  settings_entities: { entity_name: string; org_id: string | null } | null;
};
type CircleMembership = { circle_id: string; circles: { name: string; org_id: string } | null };

export default function PersonAccess() {
  const { userId } = useParams<{ userId: string }>();
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<AppRole>('user');
  const [allRoles, setAllRoles] = useState<AppRole[]>([]);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [circles, setCircles] = useState<CircleMembership[]>([]);
  const [visible, setVisible] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assignmentDraft, setAssignmentDraft] = useState<AssignmentDraft | null>(null);
  const [assignmentOrg, setAssignmentOrg] = useState<string | null>(null);
  const [orgRoleTarget, setOrgRoleTarget] = useState<(OrgRoleTarget & { orgId: string }) | null>(null);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [deviceCount, setDeviceCount] = useState<number | null>(null);
  const [customRoleKey, setCustomRoleKey] = useState<string | null>(null);
  const [customRoleLabel, setCustomRoleLabel] = useState<string | null>(null);
  const [customRoleOpen, setCustomRoleOpen] = useState(false);
  const [routeBreakdown, setRouteBreakdown] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    const [p, r, m, a, c, count, cr] = await Promise.all([
      supabase.from('profiles').select('user_id, display_name, created_at').eq('user_id', userId).maybeSingle(),
      supabase.from('user_roles').select('role').eq('user_id', userId).limit(20),
      supabase.from('entity_users').select('org_id, role, organisations(name)').eq('user_id', userId).not('org_id', 'is', null),
      supabase.from('user_assignments').select('id, assignment_type, assignment_entity_id, assignment_value, expires_at, is_primary, settings_entities(entity_name, org_id)').eq('user_id', userId),
      supabase.from('circle_members').select('circle_id, circles(name, org_id)').eq('member_type', 'user').eq('member_id', userId),
      supabase.rpc('user_visible_project_count', { _user: userId }),
      supabase.from('user_custom_roles').select('role_key, custom_roles(label)').eq('user_id', userId).maybeSingle(),
    ]);
    const failed = [p.error, r.error, m.error, a.error, c.error, count.error, cr.error].find(Boolean);
    if (failed) {
      setError(failed?.message ?? 'Could not read this person');
    } else {
      setProfile((p.data as Profile) ?? null);
      {
        // A person may hold several roles; show the most senior one.
        const all = ((r.data as { role: AppRole }[] | null) ?? []).map((x) => x.role);
        const ORDER: AppRole[] = ['admin', 'coordinator', 'doctor', 'clinic', 'lab', 'accounts', 'sales', 'customer_agent', 'designer', 'production', 'dispatch', 'receptionist', 'patient', 'user'];
        setRole(ORDER.find((x) => all.includes(x)) ?? all[0] ?? 'user');
        setAllRoles(all);
      }
      const crRow = cr.data as { role_key?: string; custom_roles?: { label?: string } | null } | null;
      setCustomRoleKey(crRow?.role_key ?? null);
      setCustomRoleLabel(crRow?.custom_roles?.label ?? crRow?.role_key ?? null);
      setMemberships((m.data as unknown as Membership[]) ?? []);
      setAssignments((a.data as unknown as Assignment[]) ?? []);
      setCircles((c.data as unknown as CircleMembership[]) ?? []);
      setVisible(Number(count.data ?? 0));
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  // How they reach those projects, not just how many. Same source as the guard
  // (public.access_edges); a failure here leaves the line off rather than
  // printing a wrong breakdown.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void supabase.rpc('access_edges' as never, { _user: userId } as never).then(({ data, error: err }) => {
      if (cancelled || err) return;
      const edges = (data ?? []) as unknown as { patient_id: string; route: string }[];
      const byRoute = new Map<string, Set<string>>();
      for (const e of edges) {
        const label = e.route === 'owner'
          ? 'named on the project'
          : e.route === 'circle'
            ? 'via Circle'
            : `via ${e.route.replace('record:', '')} record`;
        if (!byRoute.has(label)) byRoute.set(label, new Set());
        byRoute.get(label)!.add(e.patient_id);
      }
      setRouteBreakdown(
        Array.from(byRoute.entries())
          .map(([label, ids]) => `${ids.size} ${label}`)
          .sort(),
      );
    });
    return () => { cancelled = true; };
  }, [userId]);

  // Device count is a separate, non-blocking read: it is useful context, never a
  // reason to fail the page. Same live-device rule as the notice.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void countUserDevices({ data: { userId } })
      .then((r) => { if (!cancelled) setDeviceCount(r.devices); })
      .catch(() => { if (!cancelled) setDeviceCount(null); });
    return () => { cancelled = true; };
  }, [userId]);

  const name = profile?.display_name || 'Unnamed person';
  const attached = assignments.length > 0 || circles.length > 0;
  const reason = !attached
    ? 'No record or Circle is attached.'
    : 'Their attached record or Circle has no projects they can see yet.';
  const firstOrgId = useMemo(
    () => memberships[0]?.org_id ?? assignments.find((a) => a.settings_entities?.org_id)?.settings_entities?.org_id ?? null,
    [memberships, assignments],
  );

  if (loading) return <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-3"><Skeleton className="h-14 w-72" /><Skeleton className="h-64 w-full" /></div>;
  if (error) return <div className="p-4 md:p-6 max-w-5xl mx-auto"><ReadFailure what="this person's access" detail={error} onRetry={() => void load()} /></div>;
  if (!profile) return <div className="p-4 md:p-6 max-w-5xl mx-auto"><ReadFailure what="this person" detail="The person does not exist or is not visible to you." onRetry={() => void load()} /></div>;

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
      <PageHeader
        title={name}
        description="One place to see what this person can see, what they can do, and why."
        breadcrumbs={[{ label: 'Organisations & Team', to: '/workspace-setup' }, { label: 'People', to: '/team' }, { label: name }]}
        actions={isAdmin && user ? <Button variant="outline" onClick={() => setPermissionsOpen(true)}><ShieldCheck className="mr-2 h-4 w-4" />Adjust permissions</Button> : undefined}
      />

      <Card className={visible === 0 ? 'border-destructive/50' : undefined}>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="text-4xl font-semibold tabular-nums">{visible ?? '—'}</div>
            <div className="text-sm text-muted-foreground">projects visible</div>
            {routeBreakdown && routeBreakdown.length > 0 && (
              <div className="mt-1 text-xs text-muted-foreground">{routeBreakdown.join(' · ')}</div>
            )}
            {/* Several devices at once is allowed, so it is shown rather than blocked. */}
            {deviceCount !== null && (
              <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Monitor className="h-3.5 w-3.5" />
                {deviceCount === 0
                  ? 'Not signed in on any device right now'
                  : `Signed in on ${deviceCount} device${deviceCount === 1 ? '' : 's'} right now`}
              </div>
            )}
          </div>
          {visible === 0 ? (
            <Alert variant="destructive" className="max-w-xl">
              <TriangleAlert className="h-4 w-4" />
              <AlertDescription><strong>This person can see no projects.</strong> {reason}</AlertDescription>
            </Alert>
          ) : (
            <Badge variant="secondary" className="gap-1"><Eye className="h-3.5 w-3.5" />Access is active</Badge>
          )}
        </CardContent>
      </Card>

      <p className="rounded-md border bg-muted/40 p-3 text-sm">
        What someone sees comes from the record attached to them, or a Circle they are in. Their role decides what they can do with it, not what they see.
      </p>

      {userId && <EffectiveAccessCard key={`${userId}-${allRoles.join(',')}`} userId={userId} />}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-start justify-between">
            <CardTitle className="text-base">Role and permissions</CardTitle>
            <div className="flex flex-wrap items-center gap-1.5">
              {(allRoles.length ? allRoles : [role]).map((r) => <Badge key={r}>{r}</Badge>)}
              {customRoleLabel && <Badge variant="secondary">{customRoleLabel}</Badge>}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* What they do (job role) is shown separately from where they belong. */}
            {customRoleKey
              ? <RolePermissionSummary role={customRoleKey} />
              : (allRoles.length ? allRoles : [role]).map((r) => <RolePermissionSummary key={r} role={r} />)}
            {allRoles.length > 1 && !customRoleKey && (
              <p className="text-xs text-muted-foreground">They hold {allRoles.length} roles; what they may do is the sum of all of them (see “What they can use” above).</p>
            )}
            {customRoleKey && (
              <p className="text-xs text-muted-foreground">
                Their job role decides what they may do. The data they can reach stays capped at their base role ({role}).
              </p>
            )}
            {isAdmin && <Button variant="outline" size="sm" onClick={() => setRolesOpen(true)}>Add or remove roles</Button>}
            {isAdmin && <Button variant="outline" size="sm" onClick={() => setCustomRoleOpen(true)}>Change job role</Button>}
            {isAdmin && <Button variant="outline" size="sm" onClick={() => setPermissionsOpen(true)}>View or adjust exceptions</Button>}
            <Button asChild variant="ghost" size="sm"><Link to="/admin/permissions-matrix">Compare all roles</Link></Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Organisation roles</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {memberships.length === 0 ? <p className="text-sm text-muted-foreground">No organisation membership.</p> : memberships.map((m) => (
              <div key={m.org_id} className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm">
                <Link to={`/organisations/${m.org_id}?tab=people`} className="font-medium hover:underline">{m.organisations?.name ?? 'Organisation'}</Link>
                <div className="flex items-center gap-2"><Badge variant="outline">{m.role}</Badge><Button size="sm" variant="ghost" onClick={() => setOrgRoleTarget({ orgId: m.org_id, user_id: userId, label: name, org_role: m.role, global_role: role })}>Change</Button></div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-start justify-between"><CardTitle className="text-base">Attached records</CardTitle>{firstOrgId && <Button size="sm" variant="outline" onClick={() => { setAssignmentOrg(firstOrgId); setAssignmentDraft({ user_id: userId, person_label: name }); }}>Add</Button>}</CardHeader>
          <CardContent className="space-y-2">
            {assignments.length === 0 ? <p className="text-sm text-muted-foreground">No record attached.</p> : assignments.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm">
                <div><div className="font-medium">{a.settings_entities?.entity_name ?? a.assignment_value ?? 'Missing record'}</div><div className="text-xs text-muted-foreground capitalize">{a.assignment_type}{a.is_primary ? ' · primary' : ''}</div></div>
                {a.settings_entities?.org_id && <Button size="sm" variant="ghost" onClick={() => { setAssignmentOrg(a.settings_entities?.org_id ?? null); setAssignmentDraft({ assignment_id: a.id, user_id: userId, person_label: name, assignment_type: a.assignment_type, assignment_entity_id: a.assignment_entity_id, expires_at: a.expires_at, is_primary: a.is_primary }); }}>Edit</Button>}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Circles</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {circles.length === 0 ? <p className="text-sm text-muted-foreground">Not in a Circle.</p> : circles.map((c) => <div key={c.circle_id} className="flex items-center gap-2 rounded-md border p-2.5 text-sm"><Users className="h-4 w-4" />{c.circles?.name ?? 'Circle'}</div>)}
            <Button asChild size="sm" variant="ghost"><Link to="/workspace-setup?tab=advanced"><Link2 className="mr-2 h-4 w-4" />Manage Circles</Link></Button>
          </CardContent>
        </Card>
      </div>

      {assignmentOrg && <AssignmentEditorDialog orgId={assignmentOrg} draft={assignmentDraft} onClose={() => { setAssignmentDraft(null); setAssignmentOrg(null); }} onSaved={() => void load()} />}
      {orgRoleTarget && <OrgRoleDialog orgId={orgRoleTarget.orgId} target={orgRoleTarget} isPlatformAdmin={isAdmin} onClose={() => setOrgRoleTarget(null)} onSaved={() => void load()} />}
      {user && <PermissionMatrixDialog open={permissionsOpen} onOpenChange={setPermissionsOpen} userId={userId} userName={name} userRole={role} currentAdminId={user.id} currentAdminName={user.email || 'Admin'} />}
      {isAdmin && userId && <RolesEditorDialog open={rolesOpen} onOpenChange={setRolesOpen} userId={userId} name={name} onChanged={() => void load()} />}
      {user && isAdmin && userId && (
        <CustomRoleDialog
          open={customRoleOpen}
          onOpenChange={setCustomRoleOpen}
          userId={userId}
          userName={name}
          baseRole={role}
          currentKey={customRoleKey}
          adminId={user.id}
          adminName={user.email || 'Admin'}
          onSaved={() => void load()}
        />
      )}
    </div>
  );
}