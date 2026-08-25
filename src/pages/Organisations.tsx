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
import { Building2, ChevronRight } from 'lucide-react';
import { NewOrganisationDialog } from '@/components/organisations/NewOrganisationDialog';
import EntityAvatar from '@/components/EntityAvatar';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';

type Org = { id: string; name: string; slug: string | null; kind: string; is_default: boolean; created_at: string; thumbnail_url: string | null };

export default function Organisations() {
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const { memberships, loading: orgRoleLoading } = useOrgRole();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [modules, setModules] = useState<Record<string, { on: number; total: number }>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const [o, m] = await Promise.all([
        supabase.from('organisations').select('id, name, slug, kind, is_default, created_at, thumbnail_url').order('name'),
        supabase.from('org_modules').select('org_id, enabled'),
      ]);
      // A platform admin sees every tenant. Anyone else — an organisation
      // owner or admin on an ordinary global role — sees only their own.
      const all = (o.data as Org[]) ?? [];
      const mine = new Set(memberships.map((m) => m.org_id));
      setOrgs(isAdmin ? all : all.filter((x) => mine.has(x.id)));
      const agg: Record<string, { on: number; total: number }> = {};
      ((m.data as { org_id: string; enabled: boolean }[]) ?? []).forEach((r) => {
        const cur = agg[r.org_id] ?? { on: 0, total: 0 };
        cur.total += 1;
        if (r.enabled) cur.on += 1;
        agg[r.org_id] = cur;
      });
      setModules(agg);
      setLoading(false);
    })();
  }, [reloadKey, isAdmin, memberships]);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto">
      <PageHeader
        title="Organisations"
        description="Every tenant in this deployment, with the modules each one has enabled."
        breadcrumbs={[{ label: 'Admin' }, { label: 'Organisations' }]}
        actions={
          isAdmin ? (
            <NewOrganisationDialog
              onCreated={(orgId) => {
                setReloadKey((k) => k + 1);
                // Step 2 is "Owner", inside the organisation just created — not
                // back on the list, which loses the thread.
                if (orgId) navigate(`/organisations/${orgId}?tab=people`);
              }}
            />
          ) : undefined
        }
      />

      {loading || orgRoleLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : orgs.length === 0 ? (
        <EmptyState icon={Building2} title="No organisations" description="No tenant records exist yet." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organisation</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Modules enabled</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {orgs.map((o) => {
                const m = modules[o.id];
                return (
                  <TableRow key={o.id} className="cursor-pointer">
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <EntityAvatar name={o.name} url={o.thumbnail_url} />
                        <div className="min-w-0">
                          <Link to={`/organisations/${o.id}`} className="font-medium hover:underline">
                            {o.name}
                          </Link>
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
    </div>
  );
}
