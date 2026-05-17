/**
 * AlignerLotsTracker — closed-loop view of all aligner lots for a treatment.
 * Shows lifecycle per lot, with action buttons gated by status:
 *   - Approve production (with optional external vendor) when awaiting_approval
 *   - Acknowledge receipt when shipped/delivered
 *   - Mark handed over when acknowledged/delivered
 * Subscribes to realtime so all stakeholders see updates instantly.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/hooks/use-toast';
import { CheckCircle2, Factory, PackageCheck, Send, Truck, Hand, AlertCircle, ChevronDown, ChevronRight } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import {
  listLots, approveLotProduction, acknowledgeLot, handoverLot,
  type AlignerLot, type LotStatus, LOT_STATUS_LABEL,
} from '@/services/aligner-lots';

const STATUS_TONE: Record<LotStatus, string> = {
  planned: 'bg-muted text-muted-foreground',
  awaiting_approval: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  approved: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  in_production: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  ready_dispatch: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  shipped: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  delivered: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  acknowledged: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  handed_over: 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300',
  completed: 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300',
  cancelled: 'bg-destructive/15 text-destructive',
};

interface Props {
  treatmentId: string;
  arch: string;
  canManage?: boolean;
}

export default function AlignerLotsTracker({ treatmentId, arch, canManage = true }: Props) {
  const [lots, setLots] = useState<AlignerLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [approveLot, setApproveLot] = useState<AlignerLot | null>(null);
  const [ackLot, setAckLot] = useState<AlignerLot | null>(null);
  const [handLot, setHandLot] = useState<AlignerLot | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLots(await listLots(treatmentId));
    } finally {
      setLoading(false);
    }
  }, [treatmentId]);

  useEffect(() => {
    refresh();
    const ch = supabase
      .channel(`lots-${treatmentId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'aligner_lots', filter: `treatment_id=eq.${treatmentId}` },
        () => refresh())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [treatmentId, refresh]);

  if (loading) return <div className="text-xs text-muted-foreground p-3">Loading lots…</div>;
  if (lots.length === 0) {
    return <div className="text-xs text-muted-foreground p-3">No lots planned yet.</div>;
  }

  const pendingAction = lots.filter(l =>
    (canManage && l.status === 'awaiting_approval') ||
    (canManage && (l.status === 'shipped' || l.status === 'delivered') && !l.acknowledged_at) ||
    (canManage && (l.status === 'acknowledged' || l.status === 'delivered'))
  ).length;
  const nextDue = lots.find(l => l.eta_ship_date)?.eta_ship_date;

  return (
    <Card>
      <CardHeader className="pb-3 cursor-pointer select-none" onClick={() => setOpen(o => !o)}>
        <CardTitle className="text-sm flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            <Factory className="h-4 w-4 text-primary" />
            Aligner lots — {arch}
            <Badge variant="secondary" className="text-[10px]">{lots.length}</Badge>
            {pendingAction > 0 && (
              <Badge className="text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30" variant="outline">
                {pendingAction} action{pendingAction === 1 ? '' : 's'}
              </Badge>
            )}
          </span>
          {nextDue && !open && (
            <span className="text-[10px] text-muted-foreground font-normal">
              next ETA {format(new Date(nextDue), 'dd/MM/yyyy')}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      {open && (
      <CardContent className="space-y-2">
        {lots.map((lot) => (
          <div key={lot.id} className="rounded-md border p-3 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm">Lot {lot.lot_number}</span>
                <span className="text-xs text-muted-foreground">
                  Aligners {lot.from_aligner}–{lot.to_aligner}
                </span>
                <Badge variant="outline" className={STATUS_TONE[lot.status]}>
                  {LOT_STATUS_LABEL[lot.status]}
                </Badge>
                {lot.external_vendor_name && (
                  <Badge variant="secondary" className="text-[10px]">
                    Vendor: {lot.external_vendor_name}
                  </Badge>
                )}
              </div>
              <div className="flex gap-2 flex-wrap">
                {canManage && lot.status === 'awaiting_approval' && (
                  <Button size="sm" variant="default" className="h-7 text-[11px]"
                    onClick={() => setApproveLot(lot)}>
                    <Send className="h-3 w-3 mr-1" /> Approve & start production
                  </Button>
                )}
                {canManage && (lot.status === 'shipped' || lot.status === 'delivered') && !lot.acknowledged_at && (
                  <Button size="sm" variant="outline" className="h-7 text-[11px]"
                    onClick={() => setAckLot(lot)}>
                    <PackageCheck className="h-3 w-3 mr-1" /> Acknowledge receipt
                  </Button>
                )}
                {canManage && (lot.status === 'acknowledged' || lot.status === 'delivered') && (
                  <Button size="sm" variant="outline" className="h-7 text-[11px]"
                    onClick={() => setHandLot(lot)}>
                    <Hand className="h-3 w-3 mr-1" /> Mark handed over
                  </Button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              {lot.eta_ship_date && <div>ETA ship: {format(new Date(lot.eta_ship_date), 'dd/MM/yyyy')}</div>}
              {lot.shipped_at && <div className="flex items-center gap-1"><Truck className="h-3 w-3" /> Shipped {format(new Date(lot.shipped_at), 'dd/MM HH:mm')}</div>}
              {lot.delivered_at && <div className="flex items-center gap-1"><CheckCircle2 className="h-3 w-3" /> Delivered {format(new Date(lot.delivered_at), 'dd/MM HH:mm')}</div>}
              {lot.acknowledged_at && <div>Acknowledged {format(new Date(lot.acknowledged_at), 'dd/MM HH:mm')}</div>}
              {lot.handed_over_at && <div>Handed over {format(new Date(lot.handed_over_at), 'dd/MM HH:mm')}</div>}
              {lot.status === 'awaiting_approval' && (
                <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 col-span-2">
                  <AlertCircle className="h-3 w-3" /> Patient nearing end of previous lot — approve to start production
                </div>
              )}
            </div>
            {lot.notes && <div className="text-[11px] text-muted-foreground italic">{lot.notes}</div>}
          </div>
        ))}
      </CardContent>
      )}

      {approveLot && (
        <ApproveDialog lot={approveLot} onClose={() => setApproveLot(null)} onDone={refresh} />
      )}
      {ackLot && (
        <SimpleNotesDialog
          title={`Acknowledge receipt — Lot ${ackLot.lot_number}`}
          desc="Confirm the lot was physically received at the clinic. The patient will be notified that aligners are ready for pickup."
          onClose={() => setAckLot(null)}
          onSubmit={async (notes) => { await acknowledgeLot(ackLot.id, notes); setAckLot(null); refresh(); toast({ title: 'Acknowledged' }); }}
        />
      )}
      {handLot && (
        <SimpleNotesDialog
          title={`Mark handed over — Lot ${handLot.lot_number}`}
          desc="Confirm the patient has collected this lot."
          onClose={() => setHandLot(null)}
          onSubmit={async (notes) => { await handoverLot(handLot.id, notes); setHandLot(null); refresh(); toast({ title: 'Handed over' }); }}
        />
      )}
    </Card>
  );
}

function ApproveDialog({ lot, onClose, onDone }: { lot: AlignerLot; onClose: () => void; onDone: () => void }) {
  const [external, setExternal] = useState(false);
  const [vendorName, setVendorName] = useState('');
  const [vendorEmail, setVendorEmail] = useState('');
  const [vendorMessage, setVendorMessage] = useState(
    `Please manufacture aligner lot ${lot.lot_number} (stages ${lot.from_aligner}–${lot.to_aligner}, ${lot.arch} arch). ETA ship by ${lot.eta_ship_date ?? 'TBD'}.`,
  );
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (external && (!vendorEmail || !vendorEmail.includes('@'))) {
      toast({ title: 'Vendor email required', variant: 'destructive' });
      return;
    }
    setBusy(true);
    try {
      await approveLotProduction({
        lot_id: lot.id,
        vendor_name: external ? vendorName : undefined,
        vendor_email: external ? vendorEmail : undefined,
        vendor_message: external ? vendorMessage : undefined,
      });
      toast({ title: 'Production approved', description: external ? 'External vendor message logged to chat.' : 'Job created in production queue.' });
      onDone();
      onClose();
    } catch (e) {
      toast({ title: 'Failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Approve production — Lot {lot.lot_number}</DialogTitle>
          <DialogDescription>
            Aligners {lot.from_aligner}–{lot.to_aligner} ({lot.arch}). A production job will be created and the team notified.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Checkbox id="ext" checked={external} onCheckedChange={(v) => setExternal(!!v)} />
            <Label htmlFor="ext" className="text-sm cursor-pointer">Manufacture via external vendor</Label>
          </div>
          {external && (
            <div className="space-y-2 pl-6 border-l-2 border-primary/20">
              <div>
                <Label className="text-xs">Vendor name</Label>
                <Input value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="e.g. Smile Lab" />
              </div>
              <div>
                <Label className="text-xs">Vendor email</Label>
                <Input type="email" value={vendorEmail} onChange={(e) => setVendorEmail(e.target.value)} placeholder="orders@vendor.com" />
              </div>
              <div>
                <Label className="text-xs">Message to vendor</Label>
                <Textarea rows={4} value={vendorMessage} onChange={(e) => setVendorMessage(e.target.value)} />
                <p className="text-[10px] text-muted-foreground mt-1">
                  Logged to the patient chat as an outgoing communication. Configure email forwarding separately.
                </p>
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? 'Approving…' : external ? 'Approve & send to vendor' : 'Approve & start production'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SimpleNotesDialog({ title, desc, onClose, onSubmit }: {
  title: string; desc: string; onClose: () => void;
  onSubmit: (notes: string | undefined) => Promise<void>;
}) {
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{desc}</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} placeholder="Optional notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={async () => { setBusy(true); try { await onSubmit(notes || undefined); } finally { setBusy(false); } }} disabled={busy}>
            Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
