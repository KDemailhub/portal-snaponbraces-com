import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Section } from '@/components/ui/page-header';
import { Notice } from '@/components/ui/notice';
import { reviewTestData } from '@/lib/test-data-review.functions';

export default function TestDataReviewPanel() {
  const check = useServerFn(reviewTestData);
  const [data, setData] = useState<Awaited<ReturnType<typeof reviewTestData>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function run() {
    setBusy(true); setError(false); setData(null);
    try { setData(await check()); } catch { setError(true); } finally { setBusy(false); }
  }
  return <Section label="Test-record review" meta={data ? `${data.rows.length} candidates` : undefined}>
    <Button variant="outline" size="sm" onClick={run} disabled={busy}>
      <RefreshCw className={`mr-2 h-4 w-4 ${busy ? 'animate-spin' : ''}`} />{busy ? 'Checking…' : 'Check test records'}
    </Button>
    {error && <Notice tone="error">Check failed. Results are unknown; please retry.</Notice>}
    {data && <>
      <Notice tone={data.rows.length ? 'warning' : 'info'}>{data.rows.length ? 'Review candidates before cleanup. Archived and retired records may need retention.' : 'No candidates found within the checked scope.'}</Notice>
      <p className="text-xs text-muted-foreground">{data.scope}. Checked {new Date(data.checkedAt).toLocaleString('en-GB', { hour12: false })}.</p>
      {data.cappedTables.length > 0 && <Notice tone="warning">Partial results: more than 100 matches in {data.cappedTables.join(', ')}.</Notice>}
      <div className="overflow-x-auto"><table className="w-full text-left text-xs">
        <thead><tr className="border-b border-border"><th className="py-2 pr-3">Record</th><th className="py-2 pr-3">ID</th><th className="py-2">State</th></tr></thead>
        <tbody>{data.rows.map(row => <tr key={`${row.table}:${row.id}`} className="border-b border-border">
          <td className="py-2 pr-3">{row.table.replaceAll('_', ' ')}</td><td className="py-2 pr-3 font-mono whitespace-nowrap">{row.id}</td><td className="py-2 whitespace-nowrap">{row.state}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </Section>;
}