/**
 * PublicEstimate — unauthenticated share page for an Estimate.
 *
 * Reads the invoice row via anon RLS (`share_token IS NOT NULL AND unexpired`)
 * and posts approve/reject to the `estimate-decide` edge function which does
 * the actual state transition + proforma spawn under service role.
 */
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { Loader2, ShieldCheck, XCircle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { computeTotals, decideEstimate, type EstimateLine } from '@/services/estimates';
import { Dialog, DialogContent } from '@/components/ui/dialog';

interface EstimateRow {
  id: string;
  invoice_number: string | null;
  patient_name: string;
  status: string;
  type: string | null;
  is_dynamic: boolean;
  currency_local: string | null;
  items: EstimateLine[];
  share_pin: string | null;
  merchant_details: any;
  client_details: any;
}

export default function PublicEstimate() {
  const { token } = useParams<{ token: string }>();
  const [row, setRow] = useState<EstimateRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [note, setNote] = useState('');
  const [selections, setSelections] = useState<Record<string, { selected: boolean; qty: number }>>({});
  const [busy, setBusy] = useState(false);
  const [decided, setDecided] = useState<null | 'approve' | 'reject'>(null);
  const [gallery, setGallery] = useState<{ images: string[]; idx: number; name: string } | null>(null);

  useEffect(() => {
    (async () => {
      if (!token) return;
      const { data, error } = await supabase
        .from('invoices')
        .select('id, invoice_number, patient_name, status, type, is_dynamic, currency_local, items, share_pin, merchant_details, client_details')
        .eq('share_token', token)
        .maybeSingle();
      if (error || !data) { setError(error?.message ?? 'Not found'); setLoading(false); return; }
      const r = data as any as EstimateRow;
      setRow(r);
      const init: Record<string, { selected: boolean; qty: number }> = {};
      for (const l of (r.items || [])) init[l.id] = { selected: l.selected !== false && (l.optional ? true : true), qty: Number(l.qty) || 1 };
      setSelections(init);
      setLoading(false);
    })();
  }, [token]);

  const displayedLines = useMemo<EstimateLine[]>(() => {
    if (!row) return [];
    return row.items.map(l => ({
      ...l,
      qty: selections[l.id]?.qty ?? l.qty,
      selected: selections[l.id]?.selected ?? true,
    }));
  }, [row, selections]);

  const totals = useMemo(() => computeTotals(displayedLines), [displayedLines]);

  const submit = async (decision: 'approve' | 'reject') => {
    if (!token) return;
    if (row?.share_pin && pin !== row.share_pin) { toast.error('Incorrect PIN'); return; }
    setBusy(true);
    try {
      await decideEstimate({
        token,
        pin: row?.share_pin ? pin : null,
        decision,
        selections: row?.is_dynamic ? Object.entries(selections).map(([id, s]) => ({ id, selected: s.selected, qty: s.qty })) : undefined,
        note: note?.trim() ? note.trim() : undefined,
      });
      setDecided(decision);
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (error || !row) return <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">This estimate link is invalid or has expired.</div>;

  if (decided) return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <Card className="p-6 text-center max-w-md space-y-2">
        {decided === 'approve' ? <CheckCircle2 className="h-10 w-10 text-primary mx-auto" /> : <XCircle className="h-10 w-10 text-destructive mx-auto" />}
        <h2 className="text-lg font-semibold">{decided === 'approve' ? 'Estimate approved' : 'Estimate rejected'}</h2>
        <p className="text-xs text-muted-foreground">
          {decided === 'approve'
            ? 'Thank you — a proforma invoice will be sent to you shortly.'
            : 'Thanks for the feedback. The team has been notified.'}
        </p>
      </Card>
    </div>
  );

  const currency = row.currency_local ?? 'USD';

  return (
    <div className="min-h-screen bg-muted/20 p-4">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="text-center py-3">
          <h1 className="text-2xl font-semibold">Estimate {row.invoice_number}</h1>
          <p className="text-xs text-muted-foreground">Prepared for {row.patient_name}</p>
        </div>

        <Card className="p-3">
          <div className="hidden md:grid grid-cols-[1fr,60px,90px,90px,80px,110px] gap-1 text-[11px] uppercase text-muted-foreground pb-1 border-b">
            <div>Item</div><div>Qty</div><div>Unit</div><div>Freight</div><div>Tax %</div><div className="text-right">Line total</div>
          </div>
          {row.items.map(l => {
            const sel = selections[l.id] ?? { selected: true, qty: l.qty };
            const active = !l.optional || sel.selected;
            const qty = sel.qty;
            const lineTotal = active ? (qty * l.unit_price + qty * l.freight_per_unit) * (1 + l.tax_rate / 100) : 0;
            return (
              <div key={l.id} className={`grid grid-cols-1 md:grid-cols-[1fr,60px,90px,90px,80px,110px] gap-1 items-center py-1.5 border-b last:border-0 ${active ? '' : 'opacity-40'}`}>
                <div className="flex items-center gap-2">
                  {row.is_dynamic && l.optional && (
                    <input type="checkbox" checked={sel.selected} onChange={e => setSelections(s => ({ ...s, [l.id]: { ...sel, selected: e.target.checked } }))} />
                  )}
                  {l.images && l.images.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setGallery({ images: l.images!, idx: 0, name: l.name })}
                      className="h-10 w-10 rounded border overflow-hidden bg-muted shrink-0 hover:ring-2 hover:ring-primary/40"
                      aria-label={`View images for ${l.name}`}
                    >
                      <img src={l.images[0]} alt="" className="h-full w-full object-cover" loading="lazy" />
                    </button>
                  )}
                  <div>
                    <div className="text-sm">{l.name}</div>
                    {l.description && <div className="text-[11px] text-muted-foreground">{l.description}</div>}
                    {l.images && l.images.length > 1 && (
                      <button type="button" onClick={() => setGallery({ images: l.images!, idx: 0, name: l.name })} className="text-[11px] text-primary hover:underline">
                        View {l.images.length} images
                      </button>
                    )}
                  </div>
                </div>
                {row.is_dynamic ? (
                  <Input className="h-7" type="number" min={1} value={sel.qty} onChange={e => setSelections(s => ({ ...s, [l.id]: { ...sel, qty: Math.max(1, Number(e.target.value)) } }))} disabled={!active} />
                ) : <div className="text-sm">{l.qty}</div>}
                <div className="text-sm">{l.unit_price.toFixed(2)}</div>
                <div className="text-sm">{l.freight_per_unit.toFixed(2)}</div>
                <div className="text-sm">{l.tax_rate}%</div>
                <div className="text-sm text-right tabular-nums">{lineTotal.toFixed(2)}</div>
              </div>
            );
          })}
          <div className="border-t pt-2 mt-2 flex justify-end">
            <div className="text-right space-y-1">
              <div className="text-xs text-muted-foreground">Subtotal {totals.subtotal.toFixed(2)} · Freight {totals.freight.toFixed(2)} · Tax {totals.tax.toFixed(2)}</div>
              <div className="text-lg font-semibold">{currency} {totals.grand_total.toFixed(2)}</div>
            </div>
          </div>
        </Card>

        {row.status === 'approved' ? (
          <Card className="p-4 text-center text-sm text-muted-foreground">This estimate has already been approved.</Card>
        ) : row.status === 'rejected' ? (
          <Card className="p-4 text-center text-sm text-muted-foreground">This estimate was rejected.</Card>
        ) : (
          <Card className="p-3 space-y-2">
            {row.share_pin && (
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                <Input placeholder="Enter PIN to confirm" value={pin} onChange={e => setPin(e.target.value)} className="max-w-xs" />
              </div>
            )}
            <Textarea placeholder="Optional note for the team (kept private — not shown on the invoice)…" value={note} onChange={e => setNote(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => submit('reject')} disabled={busy}>Reject</Button>
              <Button onClick={() => submit('approve')} disabled={busy}>{busy ? 'Submitting…' : 'Approve'}</Button>
            </div>
          </Card>
        )}
      </div>
      <Dialog open={!!gallery} onOpenChange={o => !o && setGallery(null)}>
        <DialogContent className="max-w-3xl">
          {gallery && (
            <div className="space-y-2">
              <div className="text-sm font-medium">{gallery.name}</div>
              <div className="w-full max-h-[70vh] flex items-center justify-center bg-muted rounded overflow-hidden">
                <img src={gallery.images[gallery.idx]} alt={gallery.name} className="max-h-[70vh] object-contain" />
              </div>
              {gallery.images.length > 1 && (
                <div className="flex gap-2 overflow-x-auto">
                  {gallery.images.map((src, i) => (
                    <button key={i} type="button" onClick={() => setGallery(g => g && ({ ...g, idx: i }))}
                      className={`h-14 w-14 rounded border overflow-hidden shrink-0 ${i === gallery.idx ? 'ring-2 ring-primary' : ''}`}>
                      <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}