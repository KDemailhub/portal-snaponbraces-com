/**
 * ReportBuilderWidget — renders an AI-built (or manually-built) report spec.
 *
 * Read-only. Schema-locked via `sanitiseReportSpec`. Falls back to a
 * deterministic builder when no AI spec is present, so users always get a
 * usable report card. Includes CSV export, chart toggle, and save-as-preset.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { classifyIntent } from '@/lib/classify-intent.functions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Download, RefreshCw, BarChart3, Save, ExternalLink, Table2, LineChart as LineIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { REPORT_ENTITIES, type ReportEntity, type ReportSpec, sanitiseReportSpec, schemaForAi } from '@/lib/report-spec';
import type { WidgetProps } from '@/lib/intent-registry';

const DEFAULT_SPEC = (entity: ReportEntity): ReportSpec => {
  const meta = REPORT_ENTITIES[entity];
  return sanitiseReportSpec({
    entity,
    title: `${meta.label} — overview`,
    columns: meta.columns.slice(0, 6),
    chart: 'table',
    limit: 50,
  });
};

interface Props extends WidgetProps {
  entities?: { entity?: string; question?: string; spec?: unknown };
}

type ViewMode = 'table' | 'bar' | 'line';

export default function ReportBuilderWidget({ entities }: Props) {
  const navigate = useNavigate();
  const callClassifyIntent = useServerFn(classifyIntent);
  const { user } = useAuth();
  const initialEntity: ReportEntity =
    (entities?.entity && (entities.entity in REPORT_ENTITIES)) ? entities.entity as ReportEntity : 'invoices';
  const [spec, setSpec] = useState<ReportSpec>(() => {
    if (entities?.spec) {
      try { return sanitiseReportSpec(entities.spec); } catch { /* fall through */ }
    }
    return DEFAULT_SPEC(initialEntity);
  });
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const [askingAi, setAskingAi] = useState(false);
  const [view, setView] = useState<ViewMode>('table');
  const [presets, setPresets] = useState<{ id: string; name: string; spec: any }[]>([]);
  const [saving, setSaving] = useState(false);

  const loadData = async (s: ReportSpec) => {
    setLoading(true);
    try {
      const meta = REPORT_ENTITIES[s.entity];
      let q: any = (supabase.from(s.entity as any) as any).select(s.columns.join(',')).limit(s.limit);
      if (s.date_from) q = q.gte(meta.date_field, s.date_from);
      if (s.date_to) q = q.lte(meta.date_field, s.date_to);
      for (const f of s.filters ?? []) {
        if (f.op === 'eq') q = q.eq(f.field, f.value);
        else if (f.op === 'neq') q = q.neq(f.field, f.value);
        else if (f.op === 'gt') q = q.gt(f.field, f.value);
        else if (f.op === 'lt') q = q.lt(f.field, f.value);
        else if (f.op === 'in' && Array.isArray(f.value)) q = q.in(f.field, f.value);
      }
      const res = await q;
      if (res.error) throw res.error;
      setRows((res.data as Record<string, unknown>[] | null) ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load report');
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  const loadPresets = async () => {
    const { data } = await supabase
      .from('report_presets')
      .select('id, name, spec')
      .order('updated_at', { ascending: false })
      .limit(20);
    setPresets((data ?? []) as any);
  };

  useEffect(() => {
    loadData(spec);
    loadPresets();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);

  const askAi = async () => {
    if (!entities?.question) {
      toast.message('Type a question (e.g. "revenue by clinic last quarter")');
      return;
    }
    setAskingAi(true);
    try {
      const data = await callClassifyIntent({
        data: {
          utterance: entities.question,
          role: 'report_builder',
          report_mode: true,
        },
      });
      const next = sanitiseReportSpec((data as any)?.entities?.spec ?? (data as any)?.spec ?? data);
      setSpec(next);
      await loadData(next);
      toast.success('Report rebuilt from your question');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'AI could not build that report');
    } finally {
      setAskingAi(false);
    }
  };

  const saveAsPreset = async () => {
    if (!user) { toast.error('Sign in to save presets'); return; }
    const name = window.prompt('Preset name', spec.title);
    if (!name?.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('report_presets').insert({
        name: name.trim(),
        owner_id: user.id,
        spec: spec as any,
        is_shared: false,
      });
      if (error) throw error;
      toast.success('Preset saved');
      loadPresets();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save preset');
    } finally {
      setSaving(false);
    }
  };

  const applyPreset = (id: string) => {
    const p = presets.find(x => x.id === id);
    if (!p) return;
    try {
      const next = sanitiseReportSpec(p.spec);
      setSpec(next);
      loadData(next);
    } catch {
      toast.error('Preset spec is invalid');
    }
  };

  const openFullPage = () => {
    const encoded = encodeURIComponent(JSON.stringify(spec));
    navigate(`/finance?report=${encoded}`);
  };

  const exportCsv = () => {
    if (rows.length === 0) { toast.message('Nothing to export'); return; }
    const headers = spec.columns;
    const escape = (v: unknown) => {
      if (v == null) return '';
      const s = String(v).replace(/"/g, '""');
      return /[",\n]/.test(s) ? `"${s}"` : s;
    };
    const csv = [headers.join(','), ...rows.map(r => headers.map(h => escape(r[h])).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${spec.title.replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  };

  const summary = useMemo(() => {
    if (!spec.aggregate || !spec.aggregate_field) return null;
    const nums = rows.map(r => Number(r[spec.aggregate_field as string])).filter(n => Number.isFinite(n));
    if (nums.length === 0) return null;
    if (spec.aggregate === 'count') return rows.length;
    if (spec.aggregate === 'sum') return nums.reduce((a, b) => a + b, 0);
    if (spec.aggregate === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length;
    return null;
  }, [rows, spec]);

  // For chart: pick first column as x, first numeric as y
  const chartData = useMemo(() => {
    if (rows.length === 0) return [];
    const xKey = spec.columns[0];
    const yKey = spec.columns.find(c => rows.some(r => typeof r[c] === 'number')) ?? spec.columns[1] ?? spec.columns[0];
    return rows.slice(0, 50).map(r => ({
      x: String(r[xKey] ?? ''),
      y: Number(r[yKey]) || 0,
    }));
  }, [rows, spec.columns]);

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" /> {spec.title}
          </h3>
          <p className="text-xs text-muted-foreground">
            Pick an entity or ask a question (e.g. "revenue by clinic last quarter"). Read-only, exportable.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="text-xs">{REPORT_ENTITIES[spec.entity].label}</Badge>
            <Badge variant="secondary" className="text-xs">{rows.length} rows</Badge>
            {summary != null && (
              <Badge variant="secondary" className="text-xs">
                {spec.aggregate}: {typeof summary === 'number' ? summary.toLocaleString(undefined, { maximumFractionDigits: 2 }) : summary}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {presets.length > 0 && (
            <SearchableSelect
              value={null}
              onValueChange={applyPreset}
              className="h-8 w-40 text-xs"
              placeholder="Load preset…"
              searchPlaceholder="Search presets…"
              options={presets.map(p => ({ value: p.id, label: p.name }))}
            />
          )}
          <Select
            value={spec.entity}
            onValueChange={(v) => { const s = DEFAULT_SPEC(v as ReportEntity); setSpec(s); loadData(s); }}
          >
            <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.entries(REPORT_ENTITIES)).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center rounded-md border h-8">
            <Button size="sm" variant={view === 'table' ? 'secondary' : 'ghost'} className="h-7 px-2 rounded-none" onClick={() => setView('table')} title="Table">
              <Table2 className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant={view === 'bar' ? 'secondary' : 'ghost'} className="h-7 px-2 rounded-none" onClick={() => setView('bar')} title="Bar chart">
              <BarChart3 className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant={view === 'line' ? 'secondary' : 'ghost'} className="h-7 px-2 rounded-none" onClick={() => setView('line')} title="Line chart">
              <LineIcon className="h-3.5 w-3.5" />
            </Button>
          </div>
          {entities?.question && (
            <Button size="sm" variant="outline" onClick={askAi} disabled={askingAi}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${askingAi ? 'animate-spin' : ''}`} /> Ask AI
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => loadData(spec)} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button size="sm" variant="outline" onClick={saveAsPreset} disabled={saving}>
            <Save className="h-3.5 w-3.5 mr-1" /> Save
          </Button>
          <Button size="sm" variant="outline" onClick={openFullPage} title="Open in Financial Ledger">
            <ExternalLink className="h-3.5 w-3.5 mr-1" /> Open
          </Button>
          <Button size="sm" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="h-3.5 w-3.5 mr-1" /> Export CSV
          </Button>
        </div>
      </div>

      {view === 'table' && (
        <div className="rounded-lg border overflow-auto max-h-[420px]">
          <Table>
            <TableHeader>
              <TableRow>
                {spec.columns.map((c) => <TableHead key={c} className="text-xs">{c}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && (
                <TableRow><TableCell colSpan={spec.columns.length} className="text-center py-6 text-muted-foreground text-xs">Loading…</TableCell></TableRow>
              )}
              {!loading && rows.length === 0 && (
                <TableRow><TableCell colSpan={spec.columns.length} className="text-center py-6 text-muted-foreground text-xs">No data for this report.</TableCell></TableRow>
              )}
              {!loading && rows.map((r, i) => (
                <TableRow key={i}>
                  {spec.columns.map((c) => (
                    <TableCell key={c} className="text-xs">
                      {formatCell(r[c])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {view !== 'table' && (
        <div className="rounded-lg border h-[320px] p-2">
          {chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No data to chart.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {view === 'bar' ? (
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                  <XAxis dataKey="x" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ fontSize: 11 }} />
                  <Bar dataKey="y" fill="hsl(var(--primary))" />
                </BarChart>
              ) : (
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                  <XAxis dataKey="x" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="y" stroke="hsl(var(--primary))" strokeWidth={2} />
                </LineChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      )}
    </Card>
  );
}

function formatCell(v: unknown): string {
  if (v == null) return '—';
  if (typeof v === 'number') return v.toLocaleString();
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const d = new Date(v);
    if (!isNaN(d.getTime())) return d.toLocaleDateString('en-GB');
  }
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
