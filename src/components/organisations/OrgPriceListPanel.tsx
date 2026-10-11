/**
 * Organisation price list — this clinic's own patient prices.
 * Rows only for procedures it prices differently; everything else uses the
 * app-wide price. Admins and the organisation's owner/admin may edit (the
 * database enforces it); members see it read-only.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';
import { formatMoney } from '@/lib/money';

type Preset = { id: string; name: string; code: string | null; unit_price: number | null; type: string };
type Override = { id: string; preset_id: string; unit_price: number; currency: string };

export default function OrgPriceListPanel({ orgId, currency, canEdit }: { orgId: string; currency: string; canEdit: boolean }) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [rows, setRows] = useState<Map<string, Override>>(new Map());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const [p, o] = await Promise.all([
      supabase.from('presets').select('id, name, code, unit_price, type').in('type', ['procedure', 'service', 'fee'])
        .eq('is_deleted', false).eq('active', true).order('name').limit(2000),
      supabase.from('org_procedure_prices').select('id, preset_id, unit_price, currency').eq('org_id', orgId).limit(2000),
    ]);
    setPresets((p.data as Preset[]) ?? []);
    setRows(new Map(((o.data as Override[]) ?? []).map((r) => [r.preset_id, r])));
  };
  useEffect(() => { load(); }, [orgId]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return presets.filter((p) => (!onlyCustom || rows.has(p.id)) &&
      (!s || p.name.toLowerCase().includes(s) || (p.code ?? '').toLowerCase().includes(s))).slice(0, 200);
  }, [presets, rows, q, onlyCustom]);

  const save = async (p: Preset) => {
    const raw = drafts[p.id];
    const value = Number(raw);
    if (raw === undefined || raw === '' || !Number.isFinite(value) || value < 0) { toast.error('Enter a price of 0 or more'); return; }
    setBusy(p.id);
    const { error } = await supabase.from('org_procedure_prices')
      .upsert({ org_id: orgId, preset_id: p.id, unit_price: value, currency, is_active: true }, { onConflict: 'org_id,preset_id' });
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
          Prices this organisation charges its patients, in {currency}. Anything left blank uses the standard price.
          Commissions are worked out as shares of what is actually billed, so they follow these prices automatically.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Search procedure or code" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
          <Button variant={onlyCustom ? 'secondary' : 'outline'} size="sm" onClick={() => setOnlyCustom((v) => !v)}>
            {onlyCustom ? 'Showing clinic prices only' : `Clinic prices only (${rows.size})`}
          </Button>
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>Procedure</TableHead><TableHead className="text-right">Standard (USD)</TableHead><TableHead className="text-right">Clinic price</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {shown.map((p) => {
              const o = rows.get(p.id);
              return (
                <TableRow key={p.id}>
                  <TableCell><div className="font-medium">{p.name}</div>{p.code && <div className="text-xs text-muted-foreground">{p.code}</div>}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(Number(p.unit_price ?? 0), 'USD')}</TableCell>
                  <TableCell className="text-right">
                    {canEdit ? (
                      <Input type="number" min={0} step="0.01" className="ml-auto h-8 w-32 text-right"
                        placeholder={o ? String(o.unit_price) : 'standard'}
                        value={drafts[p.id] ?? (o ? String(o.unit_price) : '')}
                        onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))} />
                    ) : o ? <span className="tabular-nums">{formatMoney(o.unit_price, o.currency)}</span> : <Badge variant="outline">Standard</Badge>}
                    {o && o.currency !== currency && <div className="text-xs text-warning">Saved in {o.currency}</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {canEdit && <>
                      <Button size="sm" variant="outline" disabled={busy === p.id || drafts[p.id] === undefined} onClick={() => save(p)}>Save</Button>
                      {o && <Button size="sm" variant="ghost" disabled={busy === p.id} onClick={() => reset(p)}>Use standard</Button>}
                    </>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {shown.length === 200 && <p className="text-xs text-muted-foreground">Showing first 200 — search to narrow.</p>}
      </CardContent>
    </Card>
  );
}
