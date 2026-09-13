import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { ContentCard } from '@/components/ui/content-card';
import { Notice } from '@/components/ui/notice';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, Loader2 } from 'lucide-react';
import { Link } from '@/lib/router-compat';

interface ZeroAccessPerson {
  user_id: string;
  email: string | null;
  display_name: string | null;
  global_role: string | null;
  attachments: string[] | null;
  visible_projects: number;
}

/**
 * People who are attached to a record but would see nothing.
 *
 * This is the other half of the zero-access rule: refusing the next bad
 * attachment does not fix the people already in that state, and until now they
 * were invisible — the person simply signed in to an empty app. A read failure
 * here must never look like "nobody is affected".
 */
export default function ZeroAccessPeoplePanel() {
  const [rows, setRows] = useState<ZeroAccessPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('zero_access_people' as never);
    if (err) {
      setError(err.message);
      setRows(null);
    } else {
      setRows((data ?? []) as unknown as ZeroAccessPerson[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading && rows === null && !error) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking who can see nothing…
      </div>
    );
  }

  if (error) {
    return (
      <Notice tone="error" title="Could not check for people with no access">
        This is not the same as "nobody is affected" — the check itself failed.
        <Button size="sm" variant="outline" className="ml-2 h-6 text-[10px]" onClick={load}>Try again</Button>
      </Notice>
    );
  }

  if (!rows || rows.length === 0) return null;

  return (
    <ContentCard
      title="People who can see nothing"
      subtitle="Linked to a record, but that record has no projects yet. They can sign in and will see an empty app until a project exists under it."
      actions={
        <Button size="sm" variant="outline" className="gap-1.5" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Recheck
        </Button>
      }
    >
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-0">
              <Link to={`/people/${r.user_id}`} className="truncate font-medium hover:underline">{r.display_name || r.email || 'Unnamed person'}</Link>
              <div className="truncate text-xs text-muted-foreground">
                {r.email}
                {r.attachments && r.attachments.length > 0
                  ? ` · linked to ${r.attachments.join(', ')}`
                  : ' · not linked to any record'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {r.global_role && <Badge variant="outline" className="text-[10px]">{r.global_role}</Badge>}
              <Badge variant="destructive" className="text-[10px]">0 projects visible</Badge>
            </div>
          </li>
        ))}
      </ul>
    </ContentCard>
  );
}
