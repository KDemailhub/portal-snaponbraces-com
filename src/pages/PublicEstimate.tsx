/**
 * PublicEstimate — unauthenticated share page for an Estimate.
 *
 * Renders a branded document (merchant block, client block, line items,
 * terms & conditions) and lets the client accept/decline individual lines in
 * dynamic mode with ✓ / ✗ toggles. Decisions post to the `estimate-decide`
 * edge function, which flips the estimate and spawns the unpaid invoice under
 * service role. After approval the same link keeps working and shows the
 * printable invoice with only the accepted items.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Loader2, ShieldCheck, Check, X, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { estimateResolve } from '@/lib/estimate-resolve.functions';
import { computeTotals, decideEstimate, type EstimateLine } from '@/services/estimates';
import { formatMoney } from '@/lib/money';
import { Dialog, DialogContent } from '@/components/ui/dialog';

interface DocRow {
  id: string;
  invoice_number: string | null;
  patient_name: string;
  status: string;
  type: string | null;
  is_dynamic: boolean;
  currency_local: string | null;
  exchange_rate: number | null;
  items: EstimateLine[];
  pin_required: boolean;
  share_expires_at: string | null;
  due_date: string | null;
  created_at: string;
  balance_due: number | null;
  merchant_details: any;
  client_details: any;
}

export default function PublicEstimate() {
  const { token } = useParams<{ token: string }>();
  const [row, setRow] = useState<DocRow | null>(null);
  const [invoice, setInvoice] = useState<DocRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [locked, setLocked] = useState(false);
  const [lockedStub, setLockedStub] = useState<{ invoice_number: string | null; patient_name: string | null; bad_pin?: boolean } | null>(null);
  const [expiredLink, setExpiredLink] = useState(false);
  const [note, setNote] = useState('');
  const [selections, setSelections] = useState<Record<string, { selected: boolean; qty: number }>>({});
  const [busy, setBusy] = useState(false);
  const [gallery, setGallery] = useState<{ images: string[]; idx: number; name: string } | null>(null);

  const load = useCallback(async (suppliedPin?: string) => {
    if (!token) return;
    // `invoices` is not anonymously readable — the public share view resolves
    // strictly through the token-checked server function, which also enforces
    // expiry and the PIN before returning any document data.
    let payload: any;
    try {
      payload = await estimateResolve({ data: { token, pin: suppliedPin ?? null } });
    } catch {
      setError('Not found'); setLoading(false); return;
    }
    if (payload?.expired) { setExpiredLink(true); setLoading(false); return; }
    if (payload?.locked) {
      setLocked(true);
      setLockedStub(payload.stub ?? null);
      setLoading(false);
      if (payload.stub?.bad_pin) toast.error('Incorrect PIN');
      return;
    }
    setLocked(false);
    if (!payload?.doc) { setError('Not found'); setLoading(false); return; }
    const r = payload.doc as DocRow;
    setRow(r);
    const init: Record<string, { selected: boolean; qty: number }> = {};
    for (const l of (r.items || [])) init[l.id] = { selected: l.selected !== false, qty: Number(l.qty) || 1 };
    setSelections(init);
    if (payload.invoice) setInvoice(payload.invoice as DocRow);
    setLoading(false);
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const unlock = async () => {
    if (!pin.trim()) { toast.error('Enter the PIN from your email'); return; }
    setBusy(true);
    setLoading(true);
    await load(pin.trim());
    setBusy(false);
  };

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
    if (row?.pin_required && !pin.trim()) { toast.error('Enter the PIN from your email'); return; }
    setBusy(true);
    try {
      await decideEstimate({
        token,
        pin: pin.trim() ? pin.trim() : null,
        decision,
        selections: row?.is_dynamic ? Object.entries(selections).map(([id, s]) => ({ id, selected: s.selected, qty: s.qty })) : undefined,
        note: note?.trim() ? note.trim() : undefined,
      });
      toast.success(decision === 'approve' ? 'Estimate approved' : 'Estimate declined');
      setLoading(true);
      await load(pin.trim() || undefined);
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (expiredLink) return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <Card className="p-6 max-w-sm text-center space-y-1">
        <div className="text-sm font-medium">This link has expired</div>
        <div className="text-xs text-muted-foreground">Please ask us for a fresh quote.</div>
      </Card>
    </div>
  );
  if (locked) return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <Card className="p-6 max-w-sm w-full space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="h-4 w-4 text-muted-foreground" />
          Protected document
        </div>
        <p className="text-xs text-muted-foreground">
          {lockedStub?.invoice_number ? `${lockedStub.invoice_number} — ` : ''}Enter the PIN we sent you to view this document.
        </p>
        <Input
          type="password"
          placeholder="PIN"
          value={pin}
          onChange={e => setPin(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') void unlock(); }}
        />
        <Button className="w-full" onClick={() => void unlock()} disabled={busy}>{busy ? 'Checking…' : 'View document'}</Button>
      </Card>
    </div>
  );
  if (error || !row) return <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">This link is invalid or has expired.</div>;

  const doc = invoice ?? row;
  const isInvoice = !!invoice;
  const currency = doc.currency_local ?? 'USD';
  const merchant = doc.merchant_details || {};
  const client = doc.client_details || {};
  const docLines: EstimateLine[] = isInvoice ? (doc.items || []) : displayedLines;
  const docTotals = isInvoice ? computeTotals(docLines) : totals;
  const editable = !isInvoice && row.status !== 'approved' && row.status !== 'rejected';
  const expired = !!row.share_expires_at && new Date(row.share_expires_at).getTime() < Date.now();

  return (
    <div className="min-h-screen bg-muted/20 p-4 print:bg-background print:p-0">
      <div className="max-w-3xl mx-auto space-y-4 print:max-w-none print:space-y-2">
        {/* Document header */}
        <Card className="p-5 print:border-0 print:shadow-none">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="space-y-0.5">
              <div className="text-lg font-semibold">{merchant.name || 'Estimate'}</div>
              {merchant.address && <div className="text-xs text-muted-foreground whitespace-pre-line">{merchant.address}</div>}
              <div className="text-xs text-muted-foreground">
                {[merchant.email, merchant.phone].filter(Boolean).join(' · ')}
              </div>
              {merchant.gst_number && <div className="text-xs text-muted-foreground">GST/Tax ID: {merchant.gst_number}</div>}
            </div>
            <div className="text-right space-y-1">
              <h1 className="text-xl font-semibold">{isInvoice ? 'Invoice' : 'Estimate'}</h1>
              <div className="text-sm">{doc.invoice_number}</div>
              <div className="text-[11px] text-muted-foreground">
                Date {new Date(doc.created_at).toLocaleDateString('en-GB')}
                {doc.due_date ? ` · ${isInvoice ? 'Due' : 'Valid until'} ${new Date(doc.due_date).toLocaleDateString('en-GB')}` : ''}
              </div>
              <Badge variant={isInvoice ? 'default' : row.status === 'rejected' ? 'destructive' : 'secondary'} className="capitalize print:hidden">
                {isInvoice ? (doc.status === 'paid' ? 'Paid' : 'Unpaid') : expired && editable ? 'Expired' : row.status}
              </Badge>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t text-sm">
            <div className="text-[11px] uppercase text-muted-foreground">Billed to</div>
            <div className="font-medium">{client.name || doc.patient_name}</div>
            {client.contact_person && <div className="text-xs">Attn: {client.contact_person}</div>}
            {client.address && <div className="text-xs text-muted-foreground whitespace-pre-line">{client.address}</div>}
            <div className="text-xs text-muted-foreground">{[client.email, client.phone].filter(Boolean).join(' · ')}</div>
            {client.gst_number && <div className="text-xs text-muted-foreground">GST/Tax ID: {client.gst_number}</div>}
            {[client.doctor_name && `Dr. ${client.doctor_name}`, client.clinic_name, client.company_name].filter(Boolean).length > 0 && (
              <div className="text-xs text-muted-foreground">
                {[client.doctor_name && `Dr. ${client.doctor_name}`, client.clinic_name, client.company_name].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        </Card>

        {/* Lines — print uses a real table so columns never stack on A4 */}
        <div className="hidden print:block">
          <table className="w-full border-collapse" style={{ fontSize: '10pt' }}>
            <thead>
              <tr className="border-b-2 border-foreground">
                <th className="text-left py-1 px-1">#</th>
                <th className="text-left py-1 px-1">Item &amp; description</th>
                <th className="text-center py-1 px-1">Qty</th>
                <th className="text-right py-1 px-1">Unit</th>
                <th className="text-right py-1 px-1">Freight</th>
                <th className="text-center py-1 px-1">Tax %</th>
                <th className="text-right py-1 px-1">Amount</th>
              </tr>
            </thead>
            <tbody>
              {docLines
                .filter(l => isInvoice || !l.optional || (selections[l.id]?.selected ?? true))
                .map((l, i) => {
                  const qty = isInvoice ? l.qty : (selections[l.id]?.qty ?? l.qty);
                  const amount = (qty * l.unit_price + qty * l.freight_per_unit) * (1 + l.tax_rate / 100);
                  return (
                    <tr key={l.id} className="border-b border-muted align-top">
                      <td className="py-1 px-1">{i + 1}</td>
                      <td className="py-1 px-1">
                        <div>{l.name}</div>
                        {l.description && <div style={{ fontSize: '8.5pt' }} className="text-muted-foreground">{l.description}</div>}
                      </td>
                      <td className="py-1 px-1 text-center">{qty}</td>
                      <td className="py-1 px-1 text-right">{formatMoney(l.unit_price, currency)}</td>
                      <td className="py-1 px-1 text-right">{formatMoney(l.freight_per_unit, currency)}</td>
                      <td className="py-1 px-1 text-center">{l.tax_rate}%</td>
                      <td className="py-1 px-1 text-right">{formatMoney(amount, currency)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          <div className="flex justify-end mt-2" style={{ fontSize: '10pt' }}>
            <div className="w-64 space-y-1">
              <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(docTotals.subtotal, currency)}</span></div>
              <div className="flex justify-between"><span>Freight</span><span>{formatMoney(docTotals.freight, currency)}</span></div>
              <div className="flex justify-between"><span>Tax</span><span>{formatMoney(docTotals.tax, currency)}</span></div>
              <div className="flex justify-between border-t-2 border-foreground pt-1 font-bold"><span>Grand Total</span><span>{formatMoney(docTotals.grand_total, currency)}</span></div>
            </div>
          </div>
        </div>

        <Card className="p-3 print:hidden">
          <div className="hidden md:grid grid-cols-[1fr_70px_90px_90px_80px_110px] gap-1 text-[11px] uppercase text-muted-foreground pb-1 border-b">
            <div>Item</div><div>Qty</div><div>Unit</div><div>Freight</div><div>Tax %</div><div className="text-right">Line total</div>
          </div>
          {docLines.map(l => {
            const sel = selections[l.id] ?? { selected: true, qty: l.qty };
            const active = isInvoice || !l.optional || sel.selected;
            const qty = isInvoice ? l.qty : sel.qty;
            const lineTotal = active ? (qty * l.unit_price + qty * l.freight_per_unit) * (1 + l.tax_rate / 100) : 0;
            return (
              <div key={l.id} className={`grid grid-cols-1 md:grid-cols-[1fr_70px_90px_90px_80px_110px] gap-1 items-center py-1.5 border-b last:border-0 ${active ? '' : 'opacity-40'}`}>
                <div className="flex items-center gap-2">
                  {editable && row.is_dynamic && l.optional && (
                    <div className="flex items-center gap-1 print:hidden">
                      <button
                        type="button" aria-label={`Accept ${l.name}`}
                        onClick={() => setSelections(s => ({ ...s, [l.id]: { ...sel, selected: true } }))}
                        className={`h-6 w-6 rounded border flex items-center justify-center ${sel.selected ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground'}`}
                      ><Check className="h-3.5 w-3.5" /></button>
                      <button
                        type="button" aria-label={`Decline ${l.name}`}
                        onClick={() => setSelections(s => ({ ...s, [l.id]: { ...sel, selected: false } }))}
                        className={`h-6 w-6 rounded border flex items-center justify-center ${!sel.selected ? 'bg-destructive text-destructive-foreground border-destructive' : 'text-muted-foreground'}`}
                      ><X className="h-3.5 w-3.5" /></button>
                    </div>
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
                    <div className="text-sm">{l.name}{l.optional && !isInvoice ? <span className="text-[10px] text-muted-foreground ml-1">(optional)</span> : null}</div>
                    {l.description && <div className="text-[11px] text-muted-foreground">{l.description}</div>}
                    {l.images && l.images.length > 1 && (
                      <button type="button" onClick={() => setGallery({ images: l.images!, idx: 0, name: l.name })} className="text-[11px] text-primary hover:underline print:hidden">
                        View {l.images.length} images
                      </button>
                    )}
                  </div>
                </div>
                {editable && row.is_dynamic ? (
                  <Input className="h-7 print:hidden" type="number" min={1} value={sel.qty}
                    onChange={e => setSelections(s => ({ ...s, [l.id]: { ...sel, qty: Math.max(1, Number(e.target.value)) } }))}
                    disabled={!active} />
                ) : <div className="text-sm">{qty}</div>}
                <div className="text-sm">{formatMoney(l.unit_price, currency)}</div>
                <div className="text-sm">{formatMoney(l.freight_per_unit, currency)}</div>
                <div className="text-sm">{l.tax_rate}%</div>
                <div className="text-sm text-right tabular-nums">{formatMoney(lineTotal, currency)}</div>
              </div>
            );
          })}
          <div className="border-t pt-2 mt-2 flex justify-end">
            <div className="text-right space-y-1">
              <div className="text-xs text-muted-foreground">
                Subtotal {formatMoney(docTotals.subtotal, currency)} · Freight {formatMoney(docTotals.freight, currency)} · Tax {formatMoney(docTotals.tax, currency)}
              </div>
              <div className="text-lg font-semibold">{formatMoney(docTotals.grand_total, currency)}</div>
            </div>
          </div>
        </Card>

        {(merchant.terms_conditions || merchant.bank_details) && (
          <Card className="p-4 space-y-2 text-xs print:border-0 print:shadow-none">
            {merchant.bank_details && (
              <div>
                <div className="font-medium">Payment details</div>
                <div className="text-muted-foreground whitespace-pre-line">{merchant.bank_details}</div>
              </div>
            )}
            {merchant.terms_conditions && (
              <div>
                <div className="font-medium">Terms &amp; conditions</div>
                <div className="text-muted-foreground whitespace-pre-line">{merchant.terms_conditions}</div>
              </div>
            )}
          </Card>
        )}

        {isInvoice ? (
          <Card className="p-4 flex items-center justify-between gap-3 flex-wrap print:hidden">
            <div className="text-sm">
              <div className="font-medium">Your estimate was approved and converted to invoice {doc.invoice_number}.</div>
              <div className="text-xs text-muted-foreground">Print or save this page as PDF and use it for payment.</div>
            </div>
            <Button onClick={() => window.print()} className="gap-1"><Printer className="h-4 w-4" /> Print / Save PDF</Button>
          </Card>
        ) : row.status === 'rejected' ? (
          <Card className="p-4 text-center text-sm text-muted-foreground print:hidden">This estimate was declined. Please contact us if you would like a revision.</Card>
        ) : expired ? (
          <Card className="p-4 text-center text-sm text-muted-foreground print:hidden">This estimate has expired. Please request a fresh quote.</Card>
        ) : (
          <Card className="p-3 space-y-2 print:hidden">
            {row.pin_required && !pin.trim() && (
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                <Input placeholder="Enter PIN to confirm" value={pin} onChange={e => setPin(e.target.value)} className="max-w-xs" />
              </div>
            )}
            <Textarea placeholder="Comments for the team (kept private — not shown on the invoice)…" value={note} onChange={e => setNote(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => submit('reject')} disabled={busy}>Decline</Button>
              <Button onClick={() => submit('approve')} disabled={busy}>{busy ? 'Submitting…' : 'Approve & generate invoice'}</Button>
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
