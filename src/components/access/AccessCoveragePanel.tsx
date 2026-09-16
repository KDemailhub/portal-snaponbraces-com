/**
 * Access coverage — the derived access layer made visible.
 *
 * Two read-only registers, both computed by public.access_edges(), the same
 * source the page-level guard uses. Nothing here changes access.
 *
 *  - Coverage map: every record, the projects it holds, and how many people can
 *    reach them. A zero stands out.
 *  - Link integrity: the four ways a project goes quietly invisible.
 *
 * A failed read is reported as a failed read, never as "all clear".
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { ContentCard } from '@/components/ui/content-card';
import { Notice } from '@/components/ui/notice';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, Loader2, ShieldAlert } from 'lucide-react';
import { Link } from '@/lib/router-compat';

type CoverageRow = {
  entity_id: string;
  entity_name: string;
  entity_type: string;
  projects: number;
  people: number;
  routes: string;
};

type IntegrityRow = {
  kind: string;
  subject_id: string;
  subject: string | null;
  detail: string;
};

type SelfTest = { check_name: string; passed: boolean; detail: string };

const KIND_LABEL: Record<string, string> = {
  project_admin_only: 'Only an administrator can see it',
  record_without_login: 'Record with projects but nobody attached',
  project_unlinked_name: 'Written as a name, not linked to a record',
  circle_without_members: 'Circle with no members',
};

export default function AccessCoveragePanel() {
  const [coverage, setCoverage] = useState<CoverageRow[] | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityRow[] | null>(null);
  const [selfTest, setSelfTest] = useState<SelfTest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [cov, integ, test] = await Promise.all([
      supabase.rpc('entity_access_coverage' as never),
      supabase.rpc('access_integrity_register' as never),
      supabase.rpc('access_edges_selftest' as never),
    ]);
    const firstError = cov.error || integ.error || test.error;
    if (firstError) {
      setError(firstError.message);
      setCoverage(null);
      setIntegrity(null);
      setSelfTest(null);
    } else {
      setCoverage((cov.data ?? []) as unknown as CoverageRow[]);
      setIntegrity((integ.data ?? []) as unknown as IntegrityRow[]);
      setSelfTest(((test.data ?? []) as unknown as SelfTest[])[0] ?? null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading && coverage === null && !error) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Working out who can reach what…
      </div>
    );
  }

  if (error) {
    return (
      <Notice tone="error" title="Could not work out who can reach what">
        This is not the same as “everything is fine” — the check itself failed. {error}
        <Button size="sm" variant="outline" className="ml-2 h-6 text-[10px]" onClick={load}>Try again</Button>
      </Notice>
    );
  }

  // The numbers are only shown when they provably agree with the real access
  // rule. If they ever disagree, showing nothing is safer than showing a lie.
  if (selfTest && !selfTest.passed) {
    return (
      <Notice tone="error" title="These numbers are not trustworthy right now">
        The access count disagrees with the live access rule ({selfTest.detail}), so it is being
        withheld rather than shown.
      </Notice>
    );
  }

  const zeroReach = (coverage ?? []).filter((r) => r.projects > 0 && r.people === 0);

  return (
    <div className="space-y-4">
      <ContentCard
        title="Who can reach what"
        subtitle="Every clinic, lab, doctor and company record — the projects it holds and how many people can open them. A zero means only an administrator can see that work."
        actions={
          <Button size="sm" variant="outline" className="gap-1.5" onClick={load} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Recheck
          </Button>
        }
      >
        {zeroReach.length > 0 && (
          <Notice tone="warning" title={`${zeroReach.length} record(s) hold work nobody can see`} className="mb-3">
            Attach a person to the record, or add them to its Circle, and the projects under it become visible.
          </Notice>
        )}
        <ul className="divide-y">
          {(coverage ?? []).map((r) => (
            <li key={r.entity_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div className="min-w-0">
                <span className="truncate font-medium">{r.entity_name}</span>
                <div className="truncate text-xs text-muted-foreground">
                  {r.entity_type}
                  {r.routes ? ` · reached via ${r.routes.replace(/record:/g, '')}` : ' · no route in'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-[10px]">{r.projects} project{r.projects === 1 ? '' : 's'}</Badge>
                <Badge variant={r.projects > 0 && r.people === 0 ? 'destructive' : 'secondary'} className="text-[10px]">
                  {r.people} {r.people === 1 ? 'person' : 'people'}
                </Badge>
              </div>
            </li>
          ))}
          {(coverage ?? []).length === 0 && (
            <li className="py-2 text-xs text-muted-foreground">No records yet.</li>
          )}
        </ul>
      </ContentCard>

      <ContentCard
        title="Things that quietly hide work"
        subtitle="Every row here is a project, record or Circle that looks set up but grants nobody anything."
      >
        {(integrity ?? []).length === 0 ? (
          <p className="text-xs text-muted-foreground">Nothing found — every project reaches at least one person.</p>
        ) : (
          <ul className="divide-y">
            {(integrity ?? []).map((r) => (
              <li key={`${r.kind}-${r.subject_id}`} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-medium">
                    <ShieldAlert className="h-3.5 w-3.5 text-warning" />
                    {r.kind.startsWith('project') ? (
                      <Link to={`/patients/${r.subject_id}`} className="truncate hover:underline">{r.subject || 'Untitled project'}</Link>
                    ) : (
                      <span className="truncate">{r.subject || 'Unnamed'}</span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{r.detail}</div>
                </div>
                <Badge variant="outline" className="text-[10px]">{KIND_LABEL[r.kind] ?? r.kind}</Badge>
              </li>
            ))}
          </ul>
        )}
      </ContentCard>
    </div>
  );
}
