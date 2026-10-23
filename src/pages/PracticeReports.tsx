/**
 * Practice reports — doctor-wise, service-wise and monthly trend for one clinic.
 * The database decides scope: clinic heads see the whole clinic, everyone
 * else sees only their own procedures and commission.
 */
import { useEffect, useState } from 'react';
import Header from '@/components/Header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRole } from '@/hooks/useRole';
import { formatMoney } from '@/lib/money';
import { listMyOrganisations, loadPracticeAnalytics, type PracticeAnalytics } from '@/services/practice-analytics';

const RANGES = [30, 90, 180, 365];

export default function PracticeReports() {
  const { isAdmin, loading: roleLoading } = useRole() as any;
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [orgId, setOrgId] = useState('');
  const [range, setRange] = useState(90);
  const [data, setData] = useState<PracticeAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (roleLoading) return;
    listMyOrganisations(!!isAdmin)
      .then((list) => { setOrgs(list); if (list.length) setOrgId((cur) => cur || list[0].id); })
      .catch((e) => setError(e?.message ?? 'Could not load your clinics'));
  }, [isAdmin, roleLoading]);

  useEffect(() => {
    if (!orgId) return;
    setLoading(true); setError(null);
    loadPracticeAnalytics(orgId, range)
      .then(setData)
      .catch((e) => { setData(null); setError(e?.message ?? 'Could not load reports'); })
      .finally(() => setLoading(false));
  }, [orgId, range]);

  const money = (n: number) => (data?.currency ? formatMoney(n, data.currency) : Number(n || 0).toFixed(2));

  return (
    <div className="min-h-screen bg-background">
      <Header title="Practice reports" />
      <main className="container mx-auto px-3 sm:px-4 py-4 sm:py-6 max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={orgId} onValueChange={setOrgId}>
            <SelectTrigger className="w-64" aria-label="Clinic"><SelectValue placeholder="Choose clinic" /></SelectTrigger>
            <SelectContent>{orgs.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={String(range)} onValueChange={(v) => setRange(Number(v))}>
            <SelectTrigger className="w-40" aria-label="Period"><SelectValue /></SelectTrigger>
            <SelectContent>{RANGES.map((r) => <SelectItem key={r} value={String(r)}>Last {r} days</SelectItem>)}</SelectContent>
          </Select>
          {data && (
            <Badge variant="outline">{data.scope === 'organisation' ? 'Whole clinic' : 'Your own performance'}</Badge>
          )}
          {data && !data.currency && <Badge variant="outline">Clinic currency not set</Badge>}
        </div>

        {orgs.length === 0 && !error && !roleLoading && (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">You are not a member of any clinic yet.</CardContent></Card>
        )}
        {error && <div className="text-sm text-destructive">{error}</div>}
        {loading && <div className="text-sm text-muted-foreground">Loading…</div>}

        {data && !loading && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <Kpi label="Procedures" value={String(data.totals.procedures)} />
              <Kpi label="Fees" value={money(data.totals.fees_total)} />
              <Kpi label="Billed" value={money(data.totals.billed)} />
              <Kpi label="Not yet billed" value={money(data.totals.unbilled)} />
              <Kpi label="Commission earned" value={money(data.totals.commission_earned)} />
            </div>

            <Table title={data.scope === 'organisation' ? 'By doctor' : 'Your figures'}
              head={['Doctor', 'Procedures', 'Fees', 'Billed', 'Not billed', 'Commission']}
              rows={data.by_doctor.map((d) => [d.doctor, String(d.procedures), money(d.fees_total), money(d.billed), money(d.unbilled), money(d.commission_earned)])} />
            <Table title="By service" head={['Service', 'Code', 'Procedures', 'Fees']}
              rows={data.by_service.map((s) => [s.service, s.code ?? '—', String(s.procedures), money(s.fees_total)])} />
            <Table title="Monthly trend" head={['Month', 'Procedures', 'Fees']}
              rows={data.trend.map((t) => [t.month.split('-').reverse().join('/'), String(t.procedures), money(t.fees_total)])} />
          </>
        )}
      </main>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <Card><CardContent className="p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold font-mono">{value}</div>
    </CardContent></Card>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        {rows.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">No completed procedures in this period.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs"><tr>{head.map((h, i) => <th key={h} className={`p-3 ${i === 0 ? 'text-left' : 'text-right'}`}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i} className="border-t">{r.map((c, j) => <td key={j} className={`p-3 ${j === 0 ? 'font-medium' : 'text-right font-mono'}`}>{c}</td>)}</tr>
            ))}</tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
