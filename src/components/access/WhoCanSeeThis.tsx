/**
 * "Who can see this?" — the people who can open ONE project, with the route
 * beside each name. Read-only, computed by public.access_edges(), the same
 * source the page guard uses, so this panel can never disagree with reality.
 *
 * Platform administrators are shown as a separate line because they bypass the
 * project rule entirely — counting them as a route would flatter the setup.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { ContentCard } from '@/components/ui/content-card';
import { Notice } from '@/components/ui/notice';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, RefreshCw, Users } from 'lucide-react';
import { Link } from '@/lib/router-compat';

type Edge = { patient_id: string; user_id: string; route: string };

const ROUTE_LABEL = (route: string) => {
  if (route === 'owner') return 'named on the project';
  if (route === 'circle') return 'via Circle';
  if (route.startsWith('record:')) return `via ${route.slice(7)} record`;
  return route;
};

export default function WhoCanSeeThis({ patientId }: { patientId: string }) {
  const [people, setPeople] = useState<{ id: string; name: string; routes: string[]; isAdmin: boolean }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('access_edges' as never, { _patient: patientId } as never);
    if (err) {
      setError(err.message);
      setPeople(null);
      setLoading(false);
      return;
    }
    const edges = (data ?? []) as unknown as Edge[];
    const ids = Array.from(new Set(edges.map((e) => e.user_id)));
    let names: Record<string, string> = {};
    let admins = new Set<string>();
    if (ids.length > 0) {
      const [{ data: profiles }, { data: roles }] = await Promise.all([
        supabase.from('profiles').select('user_id, display_name, email').in('user_id', ids).limit(500),
        supabase.from('user_roles').select('user_id, role').in('user_id', ids).limit(500),
      ]);
      names = Object.fromEntries((profiles ?? []).map((p: any) => [p.user_id, p.display_name || p.email || 'Unnamed person']));
      admins = new Set((roles ?? []).filter((r: any) => r.role === 'admin').map((r: any) => r.user_id));
    }
    const grouped = ids.map((id) => ({
      id,
      name: names[id] ?? 'Unnamed person',
      routes: Array.from(new Set(edges.filter((e) => e.user_id === id).map((e) => ROUTE_LABEL(e.route)))),
      isAdmin: admins.has(id),
    }));
    grouped.sort((a, b) => a.name.localeCompare(b.name));
    setPeople(grouped);
    setLoading(false);
  }, [patientId]);

  useEffect(() => { void load(); }, [load]);

  const nonAdmin = (people ?? []).filter((p) => !p.isAdmin);

  return (
    <ContentCard
      title="Who can see this project"
      subtitle="Everyone who can open this case, and how they reach it."
      actions={
        <Button size="sm" variant="outline" className="gap-1.5" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Recheck
        </Button>
      }
    >
      {error ? (
        <Notice tone="error" title="Could not check who can see this">
          This is not the same as “nobody can see it” — the check itself failed. {error}
        </Notice>
      ) : loading && people === null ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking…
        </div>
      ) : (
        <>
          {nonAdmin.length === 0 && (
            <Notice tone="warning" title="Only an administrator can see this project" className="mb-3">
              Attach a person to the clinic, doctor or lab record on this case, or add them to its Circle,
              and they will see it immediately.
            </Notice>
          )}
          <ul className="divide-y">
            {(people ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <Link to={`/people/${p.id}`} className="truncate font-medium hover:underline">{p.name}</Link>
                <div className="flex flex-wrap items-center gap-1.5">
                  {p.isAdmin && <Badge variant="secondary" className="text-[10px]">administrator</Badge>}
                  {p.routes.map((r) => (
                    <Badge key={r} variant="outline" className="text-[10px]">{r}</Badge>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Users className="h-3.5 w-3.5" />
            Platform administrators can always reach every project, whatever the records say.
          </p>
        </>
      )}
    </ContentCard>
  );
}
