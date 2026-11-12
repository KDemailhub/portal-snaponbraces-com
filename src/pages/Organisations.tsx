/**
 * Organisations — READ-ONLY list of tenants (platform admin only).
 *
 * This screen performs no writes of any kind: it only SELECTs from
 * organisations and org_modules. Provisioning, toggling and membership editing
 * arrive in later steps; Admin → Identity / Users / Assignments remain the
 * places where changes are made today.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Archive, Building2, ChevronRight, CircleAlert, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import OrgRetireDialog, { type RetireTarget } from '@/components/organisations/OrgRetireDialog';
import { NewOrganisationDialog } from '@/components/organisations/NewOrganisationDialog';
import EntityAvatar from '@/components/EntityAvatar';
import { KindTag } from '@/components/ui/kind-tag';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';

type Org = { id: string; name: string; slug: string | null; kind: string; is_default: boolean; created_at: string; thumbnail_url: string | null; archived_at: string | null };

export default function Organisations({ embedded = false }: { embedded?: boolean }) {
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const { memberships, loading: orgRoleLoading } = useOrgRole();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [retireTarget, setRetireTarget] = useState<RetireTarget | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [archivedCount, setArchivedCount] = useState(0);
  const [modules, setModules] = useState<Record<string, { on: number; total: number }>>({});
  const [readiness, setReadiness] = useState<Record<string, { owner: boolean; people: number; zeroAccess: number }>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setFailed(null);
      const [o, m] = await Promise.all([
        supabase.from('organisations').select('id, name, slug, kind, is_default, created_at, thumbnail_url, archived_at').order('name'),
        supabase.from('org_modules').select('org_id, enabled'),
      ]);
      if (o.error || m.error) {
        setFailed(o.error?.message ?? m.error?.message ?? 'Could not load organisations');
        setLoading(false);
        return;
      }
      // A platform admin sees every tenant. Anyone else — an organisation
      // owner or admin on an ordinary global role — sees only their own.
      const all = (o.data as Org[]) ?? [];
      const mine = new Set(memberships.map((m) => m.org_id));
      // Archived tenants stay out of the working list until asked for.
      const visible = all.filter((x) => showArchived || !x.archived_at);
      setOrgs(isAdmin ? visible : visible.filter((x) => mine.has(x.id)));
      setArchivedCount(all.filter((x) => x.archived_at).length);
      const agg: Record<string, { on: number; total: number }> = {};
      ((m.data as { org_id: string; enabled: boolean }[]) ?? []).forEach((r) => {
        const cur = agg[r.org_id] ?? { on: 0, total: 0 };
        cur.total += 1;
        if (r.enabled) cur.on += 1;
        agg[r.org_id] = cur;
      });
      setModules(agg);
      const summaries = await Promise.all(visible.map(async (org) => {
        const { data, error } = await supabase.rpc('org_people_overview', { _org: org.id });
        if (error) return { id: org.id, error };
        const rows = (data as Array<{ user_id: string; org_role: string | null; projects_visible: number }> | null) ?? [];
        const unique = new Map(rows.map((row) => [row.user_id, row]));
        return {
          id: org.id,
          value: {
            owner: [...unique.values()].some((row) => row.org_role === 'owner'),
            people: unique.size,
            zeroAccess: [...unique.values()].filter((row) => row.projects_visible === 0).length,
          },
        };
      }));
      const summaryError = summaries.find((s) => 'error' in s && s.error);
      if (summaryError?.error) setFailed(summaryError.error.message);
      const readyRows: Record<string, { owner: boolean; people: number; zeroAccess: number }> = {};
      summaries.forEach((summary) => {
        if (summary.value) readyRows[summary.id] = summary.value;
      });
      setReadiness(readyRows);
      setLoading(false);
    })();
  }, [reloadKey, isAdmin, memberships, showArchived]);

  // The create button must exist wherever the list is shown — Workspace Setup
  // embeds this list, and hiding the button there left admins with no visible
  // way to add a clinic, lab or company organisation.
  const newOrgButton = isAdmin ? (
    <NewOrganisationDialog
      onCreated={(orgId) => {
        setReloadKey((k) => k + 1);
        // Step 2 is "Owner", inside the organisation just created — not
        // back on the list, which loses the thread.
        if (orgId) navigate(`/organisations/${orgId}?tab=people`);
      }}
    />
  ) : undefined;

  return (
    <div className={embedded ? '' : 'p-4 md:p-6 max-w-6xl mx-auto'}>
      {embedded ? (
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Organisations</h2>
            <p className="text-xs text-muted-foreground">
              Every business that signs in: your own company, each clinic, lab or distributor you serve.
            </p>
          </div>
          {newOrgButton}
        </div>
      ) : (
        <PageHeader
          title="Organisations"
          description="Every clinic, lab and company, and the features each one uses."
          breadcrumbs={[{ label: 'Admin' }, { label: 'Organisations' }]}
          actions={newOrgButton}
        />
      )}

      {failed ? (
        <EmptyState icon={CircleAlert} title="Could not load organisation setup" description="The setup check failed. This is not the same as having no organisations." action={<Button onClick={() => setReloadKey((k) => k + 1)}>Try again</Button>} />
      ) : loading || orgRoleLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : orgs.length === 0 ? (
        <EmptyState icon={Building2} title="No organisations" description="No organisations have been added yet." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organisation</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Features turned on</TableHead>
                <TableHead>People</TableHead>
                <TableHead>Next step</TableHead>
                <TableHead className="w-56 text-right">Actions</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {orgs.map((o) => {
                const m = modules[o.id];
                const ready = readiness[o.id];
                const next = !ready?.owner ? { label: 'Name owner', tab: 'people' } : ready.people < 2 ? { label: 'Add people', tab: 'people' } : ready.zeroAccess > 0 ? { label: `Fix ${ready.zeroAccess} with no access`, tab: 'people' } : !m ? { label: 'Choose features', tab: 'modules' } : null;
                return (
                  <TableRow key={o.id} className="cursor-pointer">
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <EntityAvatar name={o.name} url={o.thumbnail_url} />
                        <div className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <Link to={`/organisations/${o.id}`} className="font-medium hover:underline">
                              {o.name}
                            </Link>
                            <KindTag kind="organisation" />
                          </span>
                          {o.archived_at && (
                            <Badge variant="outline" className="ml-2 text-[10px]">
                              Archived
                            </Badge>
                          )}
                          {o.is_default && (
                            <Badge variant="secondary" className="ml-2 text-[10px]">
                              Default
                            </Badge>
                          )}
                          {o.slug && <div className="text-xs text-muted-foreground">{o.slug}</div>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="capitalize">{o.kind}</TableCell>
                    <TableCell className="text-sm">
                      {m ? `${m.on} of ${m.total}` : 'not configured (all enabled)'}
                    </TableCell>
                    <TableCell className="text-sm">{ready ? `${ready.people} · ${ready.zeroAccess} with 0 projects` : '—'}</TableCell>
                    <TableCell>{next ? <Button asChild size="sm" variant="outline"><Link to={`/organisations/${o.id}?tab=${next.tab}`}>{next.label}</Link></Button> : <Badge variant="secondary">Ready</Badge>}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button asChild size="sm" variant="outline" className="gap-1">
                          <Link to={`/organisations/${o.id}?tab=people&add=1`} aria-label={`Add a person to ${o.name}`}>
                            <UserPlus className="h-3.5 w-3.5" /> Add person
                          </Link>
                        </Button>
                        {isAdmin && !o.is_default && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Retire ${o.name}`}
                            title={o.archived_at ? 'Archived — restore or remove' : 'Archive or remove'}
                            onClick={() => setRetireTarget({ id: o.id, name: o.name, archived: !!o.archived_at })}
                          >
                            <Archive className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Link to={`/organisations/${o.id}`} aria-label={`Open ${o.name}`}>
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      {archivedCount > 0 && (
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? 'Hide archived' : `Show ${archivedCount} archived`}
        </Button>
      )}

      <OrgRetireDialog
        target={retireTarget}
        onClose={() => setRetireTarget(null)}
        onDone={() => setReloadKey((k) => k + 1)}
      />
    </div>
  );
}
