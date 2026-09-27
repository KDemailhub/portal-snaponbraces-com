/**
 * VendorTrackingPanel — manual vendor-order timeline + Mark Received.
 * Shown beneath any lot that has at least one vendor_order (outsourced).
 * Admin/coordinator/dispatch/production can advance status; everyone else read-only.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { Truck, PackageCheck } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import {
  listForLot, updateStatus, markReceived, VENDOR_STATUS_LABEL,
  type VendorOrder, type VendorOrderStatus,
} from '@/services/vendor-orders';
import { setVendorOrderCost, cancelVendorOrder } from '@/services/lot-financials';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { Switch } from '@/components/ui/switch';
import { X } from 'lucide-react';
import { currencySymbol } from '@/lib/money';
import { BASE_CURRENCY, formatBase, getCurrencySettings, getDefaultFx } from '@/lib/money';

interface Props {
  lotKind: 'aligner_lot' | 'device_lot';
  lotId: string;
}

const ADVANCEABLE_STATUSES: VendorOrderStatus[] = [
  'ready_to_send', 'email_sent', 'acknowledged', 'in_production', 'shipped_by_vendor',
];

export default function VendorTrackingPanel({ lotKind, lotId }: Props) {
  const { role, isAdmin } = useRole();
  const { can } = usePermissions();
  const canManage = isAdmin || ['coordinator', 'dispatch', 'production'].includes(role || '');
  const canEditCost = can('finance', 'edit') || can('finance', 'administer');
  const canSeeVendorIdentity = isAdmin || can('production', 'view', 'vendor_identity');
  const [orders, setOrders] = useState<VendorOrder[]>([]);

  const refresh = useCallback(async () => {
    try { setOrders(await listForLot(lotKind, lotId)); } catch {}
  }, [lotKind, lotId]);

  useEffect(() => {
    refresh();
    const ch = supabase
      .channel(`vendor-orders-${lotId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'vendor_orders', filter: `lot_id=eq.${lotId}` },
        () => refresh())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [lotId, refresh]);

  if (orders.length === 0) return null;

  const handleAdvance = async (id: string, status: VendorOrderStatus, tracking?: string) => {
    try {
      await updateStatus(id, status, tracking ? { tracking_number: tracking } : undefined);
      toast({ title: 'Vendor status updated' });
    } catch (e: any) { toast({ title: 'Update failed', description: e.message, variant: 'destructive' }); }
  };

  const handleReceive = async (id: string, notes: string) => {
    try {
      await markReceived(id, notes || undefined);
      toast({ title: 'Marked received', description: 'Lot back in internal pipeline.' });
    } catch (e: any) { toast({ title: 'Failed', description: e.message, variant: 'destructive' }); }
  };

  return (
    <div className="space-y-2 mt-2">
      {orders.map((o) => (
        <Card key={o.id} className="bg-muted/30">
          <CardContent className="p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Truck className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">
                    {canSeeVendorIdentity || (o as any).client_visible ? o.vendor_name : 'External Lab'}
                  </div>
                  {canSeeVendorIdentity && o.vendor_email && (
                    <div className="text-[11px] text-muted-foreground truncate">{o.vendor_email}</div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Badge variant="outline" className="text-[10px]">{VENDOR_STATUS_LABEL[o.status]}</Badge>
                {canManage && o.status !== 'received' && o.status !== 'cancelled' && (
                  <Button
                    size="sm" variant="ghost" className="h-6 w-6 p-0"
                    title="Cancel vendor order"
                    onClick={async () => {
                      const reason = window.prompt('Cancel reason (optional)') ?? undefined;
                      if (reason === null) return;
                      try { await cancelVendorOrder(o.id, reason); toast({ title: 'Vendor order cancelled' }); }
                      catch (e: any) { toast({ title: 'Failed', description: e.message, variant: 'destructive' }); }
                    }}
                  ><X className="h-3 w-3" /></Button>
                )}
              </div>
            </div>

            {canEditCost && o.status !== 'cancelled' && (
              <CostEditor order={o} onSaved={refresh} />
            )}

            {(o.tracking_number || o.carrier) && (
              <div className="text-xs text-muted-foreground">
                {o.carrier && <span className="mr-2">{o.carrier}</span>}
                {o.tracking_number && <span className="font-mono">{o.tracking_number}</span>}
              </div>
            )}

            {canManage && o.status !== 'received' && o.status !== 'cancelled' && (
              <div className="flex flex-wrap items-end gap-2 pt-1 border-t border-border/50">
                <div className="flex-1 min-w-[140px]">
                  <Label className="text-[10px] text-muted-foreground">Advance to</Label>
                  <Select
                    value={o.status}
                    onValueChange={(v) => handleAdvance(o.id, v as VendorOrderStatus)}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ADVANCEABLE_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>{VENDOR_STATUS_LABEL[s]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <ReceiveButton onConfirm={(notes) => handleReceive(o.id, notes)} />
              </div>
            )}

            {o.received_at && (
              <div className="text-[11px] text-success">
                Received {format(new Date(o.received_at), 'dd/MM/yyyy HH:mm')}
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ReceiveButton({ onConfirm }: { onConfirm: (notes: string) => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState('');
  if (open) {
    return (
      <div className="flex items-end gap-1">
        <Input
          placeholder="Receipt notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="h-8 text-xs w-44"
        />
        <Button size="sm" className="h-8" onClick={() => { onConfirm(notes); setOpen(false); }}>
          <PackageCheck className="h-3.5 w-3.5 mr-1" /> Confirm
        </Button>
        <Button size="sm" variant="ghost" className="h-8" onClick={() => setOpen(false)}>×</Button>
      </div>
    );
  }
  return (
    <Button size="sm" variant="default" className="h-8" onClick={() => setOpen(true)}>
      <PackageCheck className="h-3.5 w-3.5 mr-1" /> Mark received
    </Button>
  );
}

function CostEditor({ order, onSaved }: { order: VendorOrder; onSaved: () => void }) {
  const currency = ((order as any).cost_currency || 'INR') as string;
  const isForeign = currency !== BASE_CURRENCY;
  const [amount, setAmount] = useState(String((order as any).cost_amount ?? 0));
  const [fx, setFx] = useState(String((order as any).cost_fx_rate ?? ''));
  const [billable, setBillable] = useState<boolean>(!!(order as any).is_billable);
  const [visible, setVisible] = useState<boolean>(!!(order as any).client_visible);
  const [saving, setSaving] = useState(false);

  // Prefill the rate once, from settings, so the person can see and override it
  // before it is frozen onto the record.
  useEffect(() => {
    if (!isForeign || fx) return;
    void (async () => {
      const settings = await getCurrencySettings();
      setFx(String(getDefaultFx(currency, settings)));
    })();
  }, [isForeign, currency, fx]);

  const dirty =
    Number(amount || 0) !== Number((order as any).cost_amount ?? 0) ||
    Number(fx || 0) !== Number((order as any).cost_fx_rate ?? 0) ||
    billable !== !!(order as any).is_billable ||
    visible !== !!(order as any).client_visible;

  const baseEquivalent =
    isForeign && Number(fx) > 0 ? Number(amount || 0) / Number(fx) : Number(amount || 0);

  const save = async () => {
    setSaving(true);
    try {
      await setVendorOrderCost(
        order.id, Number(amount || 0), currency, billable, visible,
        isForeign ? Number(fx || 0) : 1,
      );
      toast({ title: 'Vendor cost updated', description: 'Rate frozen on the record; linked expense synced.' });
      onSaved();
    } catch (e: any) {
      toast({ title: 'Failed', description: e.message, variant: 'destructive' });
    } finally { setSaving(false); }
  };

  return (
    <div className="flex flex-wrap items-end gap-2 pt-1 border-t border-border/50">
      <div className="min-w-[110px]">
        <Label className="text-[10px] text-muted-foreground">Vendor cost ({currency})</Label>
        <div className="relative">
          <span className="text-[10px] absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground">{currencySymbol(currency)}</span>
          <Input
            value={amount} onChange={(e) => setAmount(e.target.value)}
            className="h-8 text-xs pl-6" inputMode="decimal"
          />
        </div>
      </div>
      {isForeign && (
        <div className="min-w-[130px]">
          <Label className="text-[10px] text-muted-foreground">
            Rate (1 {BASE_CURRENCY} = ? {currency})
          </Label>
          <Input
            value={fx} onChange={(e) => setFx(e.target.value)}
            className="h-8 text-xs" inputMode="decimal" placeholder="e.g. 83"
          />
        </div>
      )}
      {isForeign && (
        <span className="text-[11px] text-muted-foreground pb-2">
          ≈ {formatBase(baseEquivalent)}
        </span>
      )}
      <div className="flex items-center gap-1.5 text-[11px]">
        <Switch id={`billable-${order.id}`} checked={billable} onCheckedChange={setBillable} />
        <Label htmlFor={`billable-${order.id}`} className="text-[11px] cursor-pointer">Billable</Label>
      </div>
      <div className="flex items-center gap-1.5 text-[11px]">
        <Switch id={`visible-${order.id}`} checked={visible} onCheckedChange={setVisible} />
        <Label htmlFor={`visible-${order.id}`} className="text-[11px] cursor-pointer">Show client</Label>
      </div>
      <Button
        size="sm"
        disabled={!dirty || saving || (isForeign && !(Number(fx) > 0))}
        onClick={save}
        className="h-8"
      >
        {saving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}

