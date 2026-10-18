/**
 * Organisation price list — this clinic's own patient prices.
 * Rows only for procedures it prices differently; everything else uses the
 * app-wide price. Admins and the organisation's owner/admin may edit (the
 * database enforces it); members see it read-only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';
import { formatMoney, getCurrencySettings } from '@/lib/money';
import { getLiveFxRates } from '@/lib/fx-rates.functions';
import { previewOrgPrice, previewRate } from '@/lib/org-price-preview';
import { downloadOrgPriceWorkbook } from '@/lib/org-price-workbook';
import { Download, RefreshCw } from 'lucide-react';

type Preset = { id: string; name: string; code: string | null; unit_price: number | null; type: string; applicable_modules: string[] | null };
type Override = { id: string; preset_id: string; unit_price: number; currency: string; is_active: boolean };

export default function OrgPriceListPanel({ orgId, currency, canEdit }: { orgId: string; currency: string; canEdit: boolean }) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [rows, setRows] = useState<Map<string, Override>>(new Map());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [fx, setFx] = useState<{ rate: number | null; source: string }>({ rate: null, source: 'Checking exchange rate…' });

  const refreshRate = useCallback(async () => {
    if (currency === 'USD') { setFx({ rate: 1, source: 'USD base currency' }); return; }
    setFx({ rate: null, source: 'Checking exchange rate…' });
    try {
      const [live, settings] = await Promise.all([getLiveFxRates().catch(() => null), getCurrencySettings()]);
      const liveRate = previewRate(currency, live?.rates);
      const rate = liveRate ?? previewRate(currency, settings.default_fx);
      setFx({ rate, source: liveRate !== null ? `Market rate · ${live?.rate_date} · ${live?.source}`
        : rate !== null ? 'Workspace fallback rate' : `No exchange rate available for ${currency}` });
    } catch { setFx({ rate: null, source: `Could not load an exchange rate for ${currency}` }); }
  }, [currency]);
  useEffect(() => { void refreshRate(); }, [refreshRate]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
    const [p, o] = await Promise.all([
      supabase.from('presets').select('id, name, code, unit_price, type, applicable_modules').in('type', ['procedure', 'service', 'fee'])
        .eq('is_deleted', false).eq('active', true).order('name').limit(2000),
      supabase.from('org_procedure_prices').select('id, preset_id, unit_price, currency, is_active').eq('org_id', orgId).limit(2000),
    ]);
    if (p.error || o.error) throw new Error(p.error?.message || o.error?.message);
    setPresets((p.data as Preset[]) ?? []);
    setRows(new Map(((o.data as Override[]) ?? []).map((r) => [r.preset_id, r])));
    } catch (e) {
      setPresets([]); setRows(new Map());
      setError(e instanceof Error ? e.message : 'Could not load prices');
    } finally { setLoading(false); }
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);

  const exportPrices = async () => {
    setExporting(true);
    try {
      const date = new Date();
      const pad = (value: number) => String(value).padStart(2, '0');
      await downloadOrgPriceWorkbook({ orgId, currency, rate: fx.rate, rateSource: fx.source,
        exportedAt: `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`,
      }, presets, [...rows.values()]);
    } catch { toast.error('Could not export organisation prices'); }
    finally { setExporting(false); }
  };

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return presets.filter((p) => (!onlyCustom || rows.has(p.id)) &&
      (!s || p.name.toLowerCase().includes(s) || (p.code ?? '').toLowerCase().includes(s))).slice(0, 200);
  }, [presets, rows, q, onlyCustom]);

  const save = async (p: Preset) => {
    const raw = drafts[p.id];
    const existing = rows.get(p.id);
    if (existing && existing.currency !== currency) { toast.error(`This price is saved in ${existing.currency}. Use standard before setting a new ${currency} price.`); return; }
    const value = Number(raw);
    if (raw === undefined || raw === '' || !Number.isFinite(value) || value < 0) { toast.error('Enter a price of 0 or more'); return; }
    setBusy(p.id);
    const { error } = await supabase.from('org_procedure_prices')
      .upsert({ org_id: orgId, preset_id: p.id, unit_price: value, currency, is_active: existing?.is_active ?? true }, { onConflict: 'org_id,preset_id' });
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success(`${p.name}: clinic price saved`);
    setDrafts((d) => { const n = { ...d }; delete n[p.id]; return n; });
    load();
  };

  const reset = async (p: Preset) => {
    const r = rows.get(p.id);
    if (!r) return;
    setBusy(p.id);
    const { error } = await supabase.from('org_procedure_prices').delete().eq('id', r.id);
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success(`${p.name}: back to standard price`);
    load();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Procedure prices</CardTitle>
        <p className="text-sm text-muted-foreground">
          Organisation price overrides, in {currency}. Standard prices use the current available exchange rate.
          Commissions are worked out as shares of what is actually billed, so they follow these prices automatically.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{fx.source}{fx.rate !== null && currency !== 'USD' ? ` · 1 USD = ${fx.rate} ${currency}` : ''}</span>
          <Button size="sm" variant="ghost" onClick={() => void refreshRate()} aria-label="Refresh exchange rate"><RefreshCw className="h-4 w-4" /></Button>
        </div>
        {error && <div role="alert" className="text-sm text-destructive">{error}<Button size="sm" variant="outline" className="ml-2" onClick={() => void load()}>Retry</Button></div>}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={loading || Boolean(error) || exporting || presets.length === 0} onClick={() => void exportPrices()}><Download className="mr-2 h-4 w-4" />{exporting ? 'Exporting…' : 'Export prices (.xlsx)'}</Button>
          <Input placeholder="Search procedure or code" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
          <Button variant={onlyCustom ? 'secondary' : 'outline'} size="sm" onClick={() => setOnlyCustom((v) => !v)}>
            {onlyCustom ? 'Showing clinic prices only' : `Clinic prices only (${rows.size})`}
          </Button>
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>Procedure / service</TableHead><TableHead className="text-right">Standard ({currency})</TableHead><TableHead className="text-right">Effective price</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {shown.map((p) => {
              const o = rows.get(p.id);
              const standard = previewOrgPrice(p.unit_price, null, currency, fx.rate);
              const effective = previewOrgPrice(p.unit_price, o?.is_active ? o : null, currency, fx.rate);
              const currencyChanged = Boolean(o && o.currency !== currency);
              return (
                <TableRow key={p.id}>
                  <TableCell><div className="font-medium">{p.name}</div>{p.code && <div className="text-xs text-muted-foreground">{p.code}</div>}</TableCell>
                  <TableCell className="text-right tabular-nums">{standard ? formatMoney(standard.amount, currency) : 'Unavailable'}<div className="text-xs text-muted-foreground">{formatMoney(p.unit_price, 'USD')} USD base</div></TableCell>
                  <TableCell className="text-right">
                    <div className="mb-1 flex flex-wrap items-center justify-end gap-2"><span className="tabular-nums">{effective ? formatMoney(effective.amount, effective.currency) : 'Unavailable'}</span><Badge variant="outline">{o?.is_active ? 'Custom' : 'Standard'}</Badge></div>
                    {canEdit ? (
                      <Input type="number" min={0} step="0.01" className="ml-auto h-8 w-32 text-right"
                        aria-label={`Custom price for ${p.name} in ${o?.currency || currency}`}
                        disabled={currencyChanged || busy === p.id}
                        placeholder={o ? String(o.unit_price) : 'standard'}
                        value={drafts[p.id] ?? (o ? String(o.unit_price) : '')}
                        onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))} />
                    ) : null}
                    {currencyChanged && <div className="text-xs text-warning">Saved in {o?.currency}; use standard to replace in {currency}</div>}
                    {o && !o.is_active && <div className="text-xs text-muted-foreground">Custom price inactive</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {canEdit && <>
                      <Button size="sm" variant="outline" disabled={busy === p.id || drafts[p.id] === undefined || currencyChanged} onClick={() => save(p)}>Save</Button>
                      {o && <Button size="sm" variant="ghost" disabled={busy === p.id} onClick={() => reset(p)}>Use standard</Button>}
                    </>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {loading && <p className="text-sm text-muted-foreground" role="status">Loading prices…</p>}
        {!loading && !error && shown.length === 0 && <p className="text-sm text-muted-foreground">No matching prices.</p>}
        {shown.length === 200 && <p className="text-xs text-muted-foreground">Showing first 200 — search to narrow.</p>}
      </CardContent>
    </Card>
  );
}
