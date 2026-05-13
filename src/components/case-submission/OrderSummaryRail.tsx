/**
 * OrderSummaryRail — sticky right-rail for the case-request form.
 *
 * Shows live KPIs (services / total qty / arch scope) and an editable billing
 * matrix (name | qty | rate | line total) with an order-level discount % and
 * tax % override. Totals use the same logic the invoice draft will apply on
 * conversion. Mobile (<lg) renders inside a Sheet trigger so it doesn't
 * dominate the form.
 */
import React, { useMemo, useState } from 'react';
import { safeNum } from '@/lib/money';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ShoppingCart, Trash2, Receipt } from 'lucide-react';
import { useRegisterFab } from '@/hooks/useFabRegistry';

export interface SelectedService {
  id: string;
  presetId: string;
  name: string;
  qty: number;
  fee: number;
}


interface Props {
  services: SelectedService[];
  onUpdate: (id: string, patch: Partial<SelectedService>) => void;
  onRemove: (id: string) => void;
  archScope?: string;
  currency?: string;
  discountPct: number;
  onDiscountChange: (n: number) => void;
  taxPct: number;
  onTaxChange: (n: number) => void;
}

const Body: React.FC<Props> = ({
  services, onUpdate, onRemove, archScope, currency = 'USD',
  discountPct, onDiscountChange, taxPct, onTaxChange,
}) => {
  const subtotal = useMemo(
    () => services.reduce((s, r) => s + (r.qty || 0) * (r.fee || 0), 0),
    [services],
  );
  const discountAmt = subtotal * (discountPct / 100);
  const afterDiscount = subtotal - discountAmt;
  const taxAmt = afterDiscount * (taxPct / 100);
  const total = afterDiscount + taxAmt;
  const totalQty = services.reduce((s, r) => s + (r.qty || 0), 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-border/50 p-2 text-center bg-muted/20">
          <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Services</div>
          <div className="text-lg font-semibold tabular-nums">{services.length}</div>
        </div>
        <div className="rounded-lg border border-border/50 p-2 text-center bg-muted/20">
          <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Qty</div>
          <div className="text-lg font-semibold tabular-nums">{totalQty}</div>
        </div>
        <div className="rounded-lg border border-border/50 p-2 text-center bg-muted/20">
          <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Arch</div>
          <div className="text-xs font-medium pt-1.5 truncate">{archScope || '—'}</div>
        </div>
      </div>

      <div className="rounded-lg border border-border/50 overflow-hidden">
        <div className="grid grid-cols-12 gap-1 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted/40">
          <div className="col-span-5">Item</div>
          <div className="col-span-2 text-center">Qty</div>
          <div className="col-span-2 text-center">Rate</div>
          <div className="col-span-2 text-right">Total</div>
          <div className="col-span-1" />
        </div>
        {services.length === 0 ? (
          <div className="text-center py-6 text-xs text-muted-foreground italic">
            No services selected
          </div>
        ) : (
          services.map((r) => (
            <div key={r.id} className="grid grid-cols-12 gap-1 px-2 py-1.5 text-xs items-center border-t border-border/40">
              <div className="col-span-5 truncate" title={r.name}>{r.name}</div>
              <div className="col-span-2">
                <Input
                  type="number" min={1}
                  className="h-6 text-[11px] text-center px-1"
                  value={r.qty}
                  onChange={(e) => onUpdate(r.id, { qty: parseInt(e.target.value) || 1 })}
                />
              </div>
              <div className="col-span-2">
                <Input
                  type="number" min={0}
                  className="h-6 text-[11px] text-center px-1"
                  value={r.fee}
                  onChange={(e) => onUpdate(r.id, { fee: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div className="col-span-2 text-right tabular-nums font-medium">
                {((r.qty || 0) * (r.fee || 0)).toFixed(2)}
              </div>
              <div className="col-span-1 flex justify-end">
                <Button
                  variant="ghost" size="icon"
                  className="h-5 w-5 text-destructive"
                  onClick={() => onRemove(r.id)}
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-0.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Discount %</Label>
          <Input
            type="number" min={0} max={100}
            className="h-7 text-xs"
            value={discountPct}
            onChange={(e) => onDiscountChange(Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)))}
          />
        </div>
        <div className="space-y-0.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Tax %</Label>
          <Input
            type="number" min={0} max={100}
            className="h-7 text-xs"
            value={taxPct}
            onChange={(e) => onTaxChange(Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)))}
          />
        </div>
      </div>

      <div className="rounded-lg border border-border/50 bg-muted/30 p-2.5 space-y-1 text-xs">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="tabular-nums">{currency} {safeNum(subtotal).toFixed(2)}</span>
        </div>
        {discountPct > 0 && (
          <div className="flex justify-between text-destructive">
            <span>Discount ({discountPct}%)</span>
            <span className="tabular-nums">−{currency} {safeNum(discountAmt).toFixed(2)}</span>
          </div>
        )}
        {taxPct > 0 && (
          <div className="flex justify-between text-muted-foreground">
            <span>Tax ({taxPct}%)</span>
            <span className="tabular-nums">+{currency} {safeNum(taxAmt).toFixed(2)}</span>
          </div>
        )}
        <div className="flex justify-between pt-1 border-t border-border/50 font-semibold text-sm">
          <span>Total</span>
          <span className="tabular-nums text-primary">{currency} {safeNum(total).toFixed(2)}</span>
        </div>
      </div>
    </div>
  );
};

const OrderSummaryRail: React.FC<Props> = (props) => {
  const [open, setOpen] = useState(false);
  const totalQty = props.services.reduce((s, r) => s + (r.qty || 0), 0);
  const total = props.services.reduce((s, r) => s + (r.qty || 0) * (r.fee || 0), 0)
    * (1 - props.discountPct / 100) * (1 + props.taxPct / 100);
  // Register with the global FAB stack so this lifts above the QuickCapture FAB.
  const { visible: fabVisible } = useRegisterFab('order-summary-rail', 25);

  return (
    <>
      {/* Desktop sticky rail */}
      <Card className="hidden lg:block sticky top-4 border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-primary" />
            Order Summary
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <Body {...props} />
        </CardContent>
      </Card>

      {/* Mobile floating button + sheet */}
      <div className={`lg:hidden fixed right-4 z-30 bottom-[calc(var(--tabbar-h,0px)+136px)] ${fabVisible ? '' : 'hidden'}`}>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button size="lg" className="rounded-full shadow-lg gap-2">
              <Receipt className="w-4 h-4" />
              <span className="tabular-nums">{props.currency || 'USD'} {safeNum(total).toFixed(0)}</span>
              {totalQty > 0 && <Badge variant="secondary" className="ml-1">{totalQty}</Badge>}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto">
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-primary" />
                Order Summary
              </SheetTitle>
            </SheetHeader>
            <div className="pt-4">
              <Body {...props} />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
};

export default OrderSummaryRail;
