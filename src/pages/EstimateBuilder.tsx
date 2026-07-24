/**
 * EstimateBuilder — creates a new Estimate (invoices.type = 'estimate').
 *
 * Kept as a dedicated page (rather than folded into Billing.tsx) because the
 * flow needs product/variant picking, static-vs-dynamic mode, and a share-
 * link handoff that don't apply to standard invoices. Once approved, the
 * server (estimate-decide edge function) spawns the proforma; once paid, the
 * existing invoice flow finalises it. The Billing list surfaces every stage.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Plus, Trash2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { listProducts, listVariants, effectivePrice, type Product, type ProductVariant } from '@/services/storefront';
import { createEstimate, computeTotals, sendEstimate, type EstimateLine } from '@/services/estimates';
import { supabase } from '@/integrations/supabase/client';

export default function EstimateBuilder() {
  const navigate = useNavigate();
  const [patientId, setPatientId] = useState<string | null>(null);
  const [patientName, setPatientName] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [patientResults, setPatientResults] = useState<Array<{ id: string; display_id: string | null; patient_name: string }>>([]);
  const [isDynamic, setIsDynamic] = useState(false);
  const [lines, setLines] = useState<EstimateLine[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Simple patient/case lookup so the estimate has a target.
  useEffect(() => {
    if (!patientQuery.trim()) { setPatientResults([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('patients')
        .select('id, display_id, patient_name')
        .or(`patient_name.ilike.%${patientQuery}%,display_id.ilike.%${patientQuery}%`)
        .limit(8);
      setPatientResults((data as any) || []);
    }, 250);
    return () => clearTimeout(t);
  }, [patientQuery]);

  const totals = useMemo(() => computeTotals(lines), [lines]);

  const addLines = (newLines: EstimateLine[]) => setLines(ls => [...ls, ...newLines]);
  const updateLine = (id: string, patch: Partial<EstimateLine>) =>
    setLines(ls => ls.map(l => l.id === id ? { ...l, ...patch } : l));
  const removeLine = (id: string) => setLines(ls => ls.filter(l => l.id !== id));

  const save = async (andSend: boolean) => {
    if (!patientName.trim()) { toast.error('Pick a client / project'); return; }
    if (lines.length === 0) { toast.error('Add at least one line'); return; }
    setBusy(true);
    try {
      const inv = await createEstimate({
        patient_id: patientId,
        patient_name: patientName,
        is_dynamic: isDynamic,
        lines,
      });
      if (andSend) {
        const sent = await sendEstimate(inv.id, { expiresInDays: 30 });
        toast.success('Estimate sent');
        const url = `${window.location.origin}/estimate/${sent.share_token}`;
        navigator.clipboard?.writeText(url).catch(() => {});
        toast.message('Share link copied', { description: url });
      } else {
        toast.success('Estimate saved as draft');
      }
      navigate(`/billing/${inv.id}`);
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="p-4 space-y-4 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl font-semibold">New Estimate</h1>
        <p className="text-xs text-muted-foreground">Draft a quote from the product catalog, share it with your client, and it converts into a proforma on approval and a final invoice on payment.</p>
      </div>

      {/* Client picker */}
      <Card className="p-3 space-y-2">
        <Label>Client / Project</Label>
        {patientId ? (
          <div className="flex items-center gap-2">
            <div className="flex-1 text-sm">{patientName}</div>
            <Button size="sm" variant="ghost" onClick={() => { setPatientId(null); setPatientName(''); }}>Change</Button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search projects…" value={patientQuery} onChange={e => setPatientQuery(e.target.value)} />
            </div>
            {patientResults.length > 0 && (
              <div className="border rounded-md divide-y">
                {patientResults.map(r => (
                  <button key={r.id} type="button" className="w-full text-left px-2 py-1.5 hover:bg-accent text-sm"
                    onClick={() => { setPatientId(r.id); setPatientName(r.patient_name); setPatientResults([]); setPatientQuery(''); }}>
                    {r.patient_name} <span className="text-xs text-muted-foreground">{r.display_id}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              or use a free-form name: <Input className="h-7" value={patientName} onChange={e => setPatientName(e.target.value)} placeholder="Client name" />
            </div>
          </>
        )}
      </Card>

      {/* Mode + Lines */}
      <Card className="p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Switch checked={isDynamic} onCheckedChange={setIsDynamic} />
            <div>
              <div className="text-sm font-medium">Dynamic estimate</div>
              <div className="text-[11px] text-muted-foreground">Client can toggle optional lines and adjust quantities on the share page.</div>
            </div>
          </div>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => setPickerOpen(true)}><Plus className="h-3.5 w-3.5" /> Add from catalog</Button>
        </div>

        <div className="space-y-2">
          {lines.map(l => (
            <div key={l.id} className="grid grid-cols-[1fr,70px,90px,90px,80px,40px,40px] gap-1 items-center">
              <Input value={l.name} onChange={e => updateLine(l.id, { name: e.target.value })} />
              <Input type="number" value={l.qty} onChange={e => updateLine(l.id, { qty: Number(e.target.value) })} placeholder="Qty" />
              <Input type="number" value={l.unit_price} onChange={e => updateLine(l.id, { unit_price: Number(e.target.value) })} placeholder="Unit" />
              <Input type="number" value={l.freight_per_unit} onChange={e => updateLine(l.id, { freight_per_unit: Number(e.target.value) })} placeholder="Freight" />
              <Input type="number" value={l.tax_rate} onChange={e => updateLine(l.id, { tax_rate: Number(e.target.value) })} placeholder="Tax %" />
              {isDynamic ? (
                <label className="text-[10px] flex items-center gap-1 justify-center" title="Client can toggle off">
                  <input type="checkbox" checked={!!l.optional} onChange={e => updateLine(l.id, { optional: e.target.checked })} /> opt
                </label>
              ) : <div />}
              <Button size="icon" variant="ghost" onClick={() => removeLine(l.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>
          ))}
          {lines.length === 0 && <p className="text-xs text-muted-foreground py-4 text-center">Add lines from the catalog to get started.</p>}
        </div>

        <div className="border-t pt-2 grid grid-cols-4 gap-2 text-sm">
          <div><div className="text-[11px] text-muted-foreground">Subtotal</div>{totals.subtotal.toFixed(2)}</div>
          <div><div className="text-[11px] text-muted-foreground">Freight</div>{totals.freight.toFixed(2)}</div>
          <div><div className="text-[11px] text-muted-foreground">Tax</div>{totals.tax.toFixed(2)}</div>
          <div className="font-semibold"><div className="text-[11px] text-muted-foreground">Grand total</div>{totals.grand_total.toFixed(2)}</div>
        </div>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => save(false)} disabled={busy}>Save draft</Button>
        <Button onClick={() => save(true)} disabled={busy}>{busy ? 'Saving…' : 'Save & share'}</Button>
      </div>

      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={addLines} allowOptional={isDynamic} />
    </div>
  );
}

/* ------------------------- Product picker dialog ------------------------- */

function ProductPicker({ open, onClose, onPick, allowOptional }: {
  open: boolean; onClose: () => void;
  onPick: (lines: EstimateLine[]) => void;
  allowOptional: boolean;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Record<string, ProductVariant[]>>({});
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open) return;
    listProducts({ activeOnly: true }).then(async ps => {
      setProducts(ps);
      const vmap: Record<string, ProductVariant[]> = {};
      await Promise.all(ps.map(async p => { vmap[p.id] = await listVariants(p.id); }));
      setVariants(vmap);
    });
  }, [open]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return products;
    return products.filter(p => p.name.toLowerCase().includes(s) || (p.description ?? '').toLowerCase().includes(s));
  }, [products, q]);

  const pick = (p: Product, v?: ProductVariant) => {
    const eff = effectivePrice(p, v);
    onPick([{
      id: crypto.randomUUID(),
      product_id: p.id,
      variant_id: v?.id ?? null,
      name: v ? `${p.name} — ${v.name}` : p.name,
      description: p.description ?? null,
      qty: 1,
      unit_price: eff.unit_price,
      freight_per_unit: eff.freight_per_unit,
      tax_rate: 0,
      images: p.images ?? [],
      optional: allowOptional ? false : undefined,
      selected: true,
    }]);
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Add from catalog</DialogTitle></DialogHeader>
        <Input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="max-h-[400px] overflow-y-auto space-y-1">
          {filtered.map(p => (
            <div key={p.id} className="border rounded p-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">{p.name}</div>
                  <div className="text-[11px] text-muted-foreground">{p.kind} · base {p.base_price}</div>
                </div>
                {(!variants[p.id] || variants[p.id].length === 0) && (
                  <Button size="sm" variant="outline" onClick={() => { pick(p); }}>Add</Button>
                )}
              </div>
              {variants[p.id]?.length ? (
                <div className="mt-1 space-y-1">
                  {variants[p.id].map(v => (
                    <div key={v.id} className="flex items-center justify-between text-xs pl-3">
                      <span>{v.name} · {v.price_override ?? p.base_price}</span>
                      <Button size="sm" variant="ghost" onClick={() => pick(p, v)}>Add</Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          {filtered.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">No products.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}