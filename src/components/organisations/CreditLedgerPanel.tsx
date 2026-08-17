/**
 * CreditLedgerPanel — read-only view of client credit held in credit_lots,
 * with the void action (voiding a lot never touches a receipt; the DB
 * function enforces that).
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { toast } from 'sonner';

type Lot = {
  id: string;
  original_amount: number;
  remaining_amount: number | null;
  currency: string | null;
  created_via: string | null;
  is_void: boolean | null;
  notes: string | null;
  expires_at: string | null;
  created_at: string;
  source_invoice_id: string | null;
  source_receipt_id: string | null;
};

const money = (n: number, c?: string | null) => `${c || 'INR'} ${Number(n || 0).toFixed(2)}`;

export default function CreditLedgerPanel() {
  const [lots, setLots] = useState<Lot[]>([]);
  const [loading, setLoading] = useState(true);
  const [voidTarget, setVoidTarget] = useState<Lot | null>(null);
  const [reason, setReason] = useState('');
  const voidGuard = useSubmitGuard();

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('credit_lots')
      .select('id, original_amount, remaining_amount, currency, created_via, is_void, notes, expires_at, created_at, source_invoice_id, source_receipt_id')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) toast.error(error.message);
    setLots((data as unknown as Lot[]) ?? []);
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const live = lots.filter((l) => !l.is_void);
  const held = live.reduce((s, l) => s + Number(l.remaining_amount ?? l.original_amount ?? 0), 0);

  const doVoid = async () => {
    if (!voidTarget) return;
    const { error } = await supabase.rpc('void_credit_lot', { _lot_id: voidTarget.id, _reason: reason || undefined });
    if (error) { toast.error(error.message); return; }
    toast.success('Credit lot voided');
    setVoidTarget(null);
    setReason('');
    await load();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Client credit ledger</CardTitle>
        <p className="text-sm text-muted-foreground">
          Credit held from overpayments. Refundable to credit only, never cash. Voiding a lot never edits a receipt.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-4 text-sm">
          <span><span className="text-muted-foreground">Live lots:</span> {live.length}</span>
          <span><span className="text-muted-foreground">Credit held:</span> {money(held, live[0]?.currency)}</span>
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading credit lots…</p>
        ) : lots.length === 0 ? (
          <p className="text-sm text-muted-foreground">No credit lots recorded.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Created</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Remaining</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lots.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{new Date(l.created_at).toLocaleDateString('en-GB')}</TableCell>
                  <TableCell>{money(l.original_amount, l.currency)}</TableCell>
                  <TableCell>{money(Number(l.remaining_amount ?? l.original_amount), l.currency)}</TableCell>
                  <TableCell><Badge variant="outline">{l.created_via || 'auto'}</Badge></TableCell>
                  <TableCell>{l.expires_at ? new Date(l.expires_at).toLocaleDateString('en-GB') : '—'}</TableCell>
                  <TableCell>
                    {l.is_void
                      ? <Badge variant="outline" title={l.notes || undefined}>Void</Badge>
                      : <Badge variant="secondary">Live</Badge>}
                  </TableCell>
                  <TableCell className="text-right">
                    {l.is_void ? null : (
                      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => { setVoidTarget(l); setReason(''); }}>
                        Void
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={!!voidTarget} onOpenChange={(o) => { if (!o) setVoidTarget(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Void credit lot</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            This removes {voidTarget ? money(Number(voidTarget.remaining_amount ?? voidTarget.original_amount), voidTarget.currency) : ''} of
            available credit. Receipts are left untouched and the original lot is retained for audit.
          </p>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (recorded on the lot)" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>Cancel</Button>
            <SubmitButton
              variant="destructive"
              busy={voidGuard.busy}
              stage={voidGuard.stage}
              onClick={() => voidGuard.run(async (setStage) => { setStage('Voiding credit lot…'); await doVoid(); })}
            >
              Void lot
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
