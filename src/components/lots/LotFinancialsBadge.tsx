/**
 * LotFinancialsBadge — small chip showing cost / margin for a lot.
 * Hidden from users without `finance.view.lot_costs` permission.
 * Click opens a drawer with full breakdown + invoice linking (admin/accounts).
 */
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Wallet } from 'lucide-react';
import { currencySymbol as curSym } from '@/lib/money';
import { toast } from '@/hooks/use-toast';
import { usePermissions } from '@/hooks/usePermissions';
import {
  getLotFinancials, listPatientInvoices, linkVendorOrderToInvoice,
  type LotFinancials,
} from '@/services/lot-financials';
import { listForLot, type VendorOrder } from '@/services/vendor-orders';

interface Props {
  lotId: string;
  lotKind: 'aligner_lot' | 'device_lot';
  patientId: string;
}

const fmt = (n: number, cur = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n || 0);

export default function LotFinancialsBadge({ lotId, lotKind, patientId }: Props) {
  const { can } = usePermissions();
  const canSeeCosts = can('finance', 'view', 'lot_costs');
  const [fin, setFin] = useState<LotFinancials | null>(null);
  const [finError, setFinError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const loadFin = () => {
    setFinError(null);
    getLotFinancials(lotId).then((row) => { setFin(row); }).catch((e: unknown) => {
      // A failed money read must never look like "no cost recorded".
      setFinError(e instanceof Error ? e.message : 'read failed');
    });
  };

  useEffect(() => {
    if (!canSeeCosts) return;
    loadFin();
  }, [canSeeCosts, lotId]);

  if (!canSeeCosts) return null;
  if (finError) {
    return (
      <button
        type="button"
        onClick={loadFin}
        className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] text-destructive"
        title={`Costs could not be loaded: ${finError}`}
      >
        <Wallet className="h-3 w-3" /> Costs unavailable — retry
      </button>
    );
  }
  if (!fin) return null;
  const hasCost = fin.vendor_cost_total > 0 || fin.shipping_cost_total > 0;
  if (!hasCost && fin.invoice_revenue_total === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-[10px] hover:bg-accent transition"
        title="Batch costs"
      >
        <Wallet className="h-3 w-3" />
        <span>Cost {fmt(fin.vendor_cost_total + fin.shipping_cost_total)}</span>
        {fin.invoice_revenue_total > 0 && (
          <span className={fin.margin >= 0 ? 'text-success' : 'text-destructive'}>
            · M {fmt(fin.margin)}
          </span>
        )}
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Batch costs</SheetTitle>
            <SheetDescription className="capitalize">{fin.device_type} · {fin.lot_status.replace(/_/g, ' ')}</SheetDescription>
          </SheetHeader>
          <FinancialsDrawerBody lotId={lotId} lotKind={lotKind} patientId={patientId} fin={fin} onChanged={loadFin} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function FinancialsDrawerBody({
  lotId, lotKind, patientId, fin, onChanged,
}: { lotId: string; lotKind: 'aligner_lot' | 'device_lot'; patientId: string; fin: LotFinancials; onChanged: () => void }) {
  const { can } = usePermissions();
  const canLinkInvoice = can('finance', 'edit') || can('finance', 'administer');
  const [orders, setOrders] = useState<VendorOrder[]>([]);
  const [invoices, setInvoices] = useState<Array<{ id: string; invoice_number: string | null; display_id: string | null; amount_usd: number; balance_due: number; status: string; is_locked: boolean }>>([]);
  const [pickedInvoice, setPickedInvoice] = useState<string>('');
  const [pickedOrder, setPickedOrder] = useState<string>('');
  const [overridePrice, setOverridePrice] = useState<string>('');
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [invoicesError, setInvoicesError] = useState<string | null>(null);

  const load = () => {
    setOrdersError(null);
    setInvoicesError(null);
    listForLot(lotKind, lotId).then(setOrders)
      .catch((e: unknown) => setOrdersError(e instanceof Error ? e.message : 'read failed'));
    if (canLinkInvoice) {
      listPatientInvoices(patientId).then((rows) => setInvoices(rows as never))
        .catch((e: unknown) => setInvoicesError(e instanceof Error ? e.message : 'read failed'));
    }
  };

  useEffect(() => {
    load();
  }, [lotKind, lotId, patientId, canLinkInvoice]);

  const handleLink = async () => {
    if (!pickedOrder || !pickedInvoice) return;
    try {
      const price = overridePrice ? Number(overridePrice) : undefined;
      await linkVendorOrderToInvoice(pickedOrder, pickedInvoice, price);
      toast({ title: 'Linked to invoice' });
      setPickedOrder(''); setPickedInvoice(''); setOverridePrice('');
      onChanged();
    } catch (e: any) {
      toast({ title: 'Link failed', description: e.message, variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4 py-4">
      {/* Summary */}
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Vendor cost" value={fmt(fin.vendor_cost_total)} />
        <Stat label="Shipping" value={fmt(fin.shipping_cost_total)} />
        <Stat label="Invoiced (patient)" value={fmt(fin.invoice_revenue_total)} />
        <Stat
          label="Margin"
          value={fmt(fin.margin)}
          tone={fin.margin >= 0 ? 'pos' : 'neg'}
        />
      </div>

      {invoicesError && (
        <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          Invoices for this project could not be loaded — linking is unavailable until they load.
          <Button size="sm" variant="outline" className="ml-2 h-6 text-[10px]" onClick={load}>Try again</Button>
        </div>
      )}

      {/* Vendor orders */}
      <div>
        <div className="text-xs font-semibold text-muted-foreground mb-2">Outsourced orders</div>
        {ordersError ? (
          <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
            Outsourced orders could not be loaded. Please try again.
            <Button size="sm" variant="outline" className="ml-2 h-6 text-[10px]" onClick={load}>Try again</Button>
          </div>
        ) : orders.length === 0 ? (
          <div className="text-xs text-muted-foreground">No outsourced orders for this batch.</div>
        ) : (
          <div className="space-y-1">
            {orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between rounded border p-2 text-xs">
                <div className="min-w-0">
                  <div className="font-medium truncate">{o.vendor_name}</div>
                  <div className="text-[10px] text-muted-foreground">{o.status.replace(/_/g, ' ')}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="outline" className="text-[10px]">
                    {curSym((o as any).cost_currency || 'INR')}{fmt((o as any).cost_amount ?? 0)}
                  </Badge>
                  {(o as any).is_billable && <Badge className="text-[10px]" variant="secondary">Billable</Badge>}
                  {(o as any).client_visible && <Badge className="text-[10px]" variant="outline">Visible</Badge>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Link to invoice (admin/accounts) */}
      {canLinkInvoice && orders.some((o) => (o as any).cost_amount > 0) && (
        <div className="space-y-2 rounded border p-3 bg-muted/20">
          <div className="text-xs font-semibold">Add billable line to invoice</div>
          <div className="grid grid-cols-1 gap-2">
            <div>
              <Label className="text-[10px]">Outsourced order</Label>
              <Select value={pickedOrder} onValueChange={setPickedOrder}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Choose outsourced order" /></SelectTrigger>
                <SelectContent>
                  {orders.filter((o) => (o as any).cost_amount > 0).map((o) => (
                    <SelectItem key={o.id} value={o.id}>{o.vendor_name} — {fmt((o as any).cost_amount)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10px]">Target invoice</Label>
              <Select value={pickedInvoice} onValueChange={setPickedInvoice}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Pick invoice" /></SelectTrigger>
                <SelectContent>
                  {invoices.filter((i) => !i.is_locked).map((i) => (
                    <SelectItem key={i.id} value={i.id}>
                      {i.invoice_number || i.display_id || i.id.slice(0, 6)} — {fmt(i.amount_usd)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10px]">Special price (optional)</Label>
              <Input value={overridePrice} onChange={(e) => setOverridePrice(e.target.value)} placeholder="Defaults to vendor cost" className="h-8 text-xs" />
            </div>
            <Button size="sm" disabled={!pickedOrder || !pickedInvoice} onClick={handleLink}>
              Add line
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'pos' | 'neg' }) {
  return (
    <div className="rounded border p-2">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className={`text-sm font-semibold ${tone === 'pos' ? 'text-success' : tone === 'neg' ? 'text-destructive' : ''}`}>{value}</div>
    </div>
  );
}
