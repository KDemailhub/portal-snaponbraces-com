/**
 * Look-alike names — read-only reconciliation.
 *
 * A record (clinic / lab / company / vendor) and an organisation may legitimately
 * carry the same name, and nothing in the database prevents it. What used to be
 * impossible was SEEING it. This panel lists every name that exists more than
 * once across the two object kinds, so duplicates are visible work instead of
 * something found by accident months later.
 *
 * It performs no writes and changes nobody's access. Moving a record to a
 * different organisation is a separate, deliberate access decision.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { KindTag } from '@/components/ui/kind-tag';
import { ReadFailure } from '@/components/ui/read-failure';
import { Link } from '@/lib/router-compat';
import type { ObjectKind } from '@/lib/object-kind';

type Item = { id: string; name: string; kind: ObjectKind; subtype: string | null; to: string | null };

const normalise = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export default function LookAlikeNamesPanel() {
  const [groups, setGroups] = useState<Item[][]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setFailed(null);
      const [orgs, recs] = await Promise.all([
        supabase.from('organisations').select('id, name').order('name').limit(500),
        supabase
          .from('settings_entities')
          .select('id, entity_name, entity_type')
          .eq('is_deleted', false)
          .order('entity_name')
          .limit(1000),
      ]);
      if (cancelled) return;
      if (orgs.error || recs.error) {
        setFailed(orgs.error?.message ?? recs.error?.message ?? 'Unknown problem');
        setLoading(false);
        return;
      }
      const items: Item[] = [
        ...(((orgs.data as { id: string; name: string }[] | null) ?? []).map((o) => ({
          id: o.id,
          name: o.name,
          kind: 'organisation' as const,
          subtype: null,
          to: `/organisations/${o.id}`,
        }))),
        ...(((recs.data as { id: string; entity_name: string; entity_type: string }[] | null) ?? []).map((r) => ({
          id: r.id,
          name: r.entity_name,
          kind: 'record' as const,
          subtype: r.entity_type,
          to: null,
        }))),
      ];
      const byName = new Map<string, Item[]>();
      items.forEach((i) => {
        const k = normalise(i.name);
        if (!k) return;
        byName.set(k, [...(byName.get(k) ?? []), i]);
      });
      setGroups([...byName.values()].filter((g) => g.length > 1));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Look-alike names</CardTitle>
        <p className="text-sm text-muted-foreground">
          Names that exist more than once. This is allowed — an organisation and the place work is booked to often share
          a name — but if two of these are the same real business, use one and retire the extra.
        </p>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>
        ) : failed ? (
          <ReadFailure what="look-alike names" detail={failed} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No duplicated names. Nothing to reconcile.</p>
        ) : (
          <div className="divide-y rounded-md border">
            {groups.map((g) => (
              <div key={normalise(g[0].name)} className="space-y-1 p-2.5">
                <p className="text-sm font-medium">{g[0].name}</p>
                <ul className="flex flex-wrap gap-2">
                  {g.map((i) => (
                    <li key={`${i.kind}-${i.id}`} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {i.to ? (
                        <Link to={i.to} className="hover:underline">{i.name}</Link>
                      ) : (
                        <span>{i.name}</span>
                      )}
                      <KindTag kind={i.kind} subtype={i.subtype} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
