/**
 * Credit note panel — issue a correction against an issued invoice and list the
 * credit notes already raised against it.
 *
 * The original invoice is never edited here. `issue_credit_note` in the database
 * creates a separate document in the CN-YYYY-NNNN series, links it through
 * parent_invoice_id, and lets the original's balance move as a consequence.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { FileMinus, Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import { issueCreditNote, listCreditNotes } from '@/services/billing';
import { safeNum } from '@/lib/money';

type CreditNoteRow = {
  id: string;
  invoice_number: string | null;
  amount_usd: number | null;
  currency_local: string | null;
  created_at: string;
  status: string | null;
};

interface Props {
  invoiceId: string;
  invoiceNumber: string;
  invoiceTotal: number;
  status: string;
  currencySymbol: string;
  canIssue: boolean;
  onIssued?: () => void;
}

export default function CreditNotePanel({
  invoiceId, invoiceNumber, invoiceTotal, status, currencySymbol, canIssue, onIssued,
}: Props) {
  const [rows, setRows] = useState<CreditNoteRow[]>([]);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const { busy, stage, run } = useSubmitGuard();

  const load = useCallback(async () => {
    const { rows: data } = await listCreditNotes(invoiceId);
    setRows((data as unknown as CreditNoteRow[]) || []);
  }, [invoiceId]);

  useEffect(() => { void load(); }, [load]);

  const credited = rows.reduce((s, r) => s + Math.abs(safeNum(r.amount_usd)), 0);
  const remaining = Math.max(safeNum(invoiceTotal) - credited, 0);
  const correctable = !['draft', 'cancelled'].includes((status || '').toLowerCase());

  const submit = async () => {
    const amt = parseFloat(amount);
    if (!Number.isFinite(amt) || amt <= 0) { toast.error('Enter a positive amount'); return; }
    await run(async () => {
      const res = await issueCreditNote({ invoiceId, amount: amt, reason: reason || null });
      if (!res.saved) { toast.error(res.error || 'Credit note refused'); return; }
      toast.success(`Credit note ${res.data.credit_note_number} issued`);
      setOpen(false);
      setAmount(''); setReason('');
      await load();
      onIssued?.();
    });
  };

  if (rows.length === 0 && !(canIssue && correctable)) return null;

  return (
    <Card>
      <CardHeader className="pb-3 flex flex-row items-center justify-between">
        <CardTitle className="text-sm flex items-center gap-2">
          <FileMinus className="w-4 h-4" /> Credit Notes
        </CardTitle>
        {canIssue && correctable && remaining > 0 && (
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setOpen(true)}>
            Issue Credit Note
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-[11px] text-muted-foreground">
          A credit note is a separate document. {invoiceNumber || 'This invoice'} is never edited —
          its balance moves as a consequence. Credited so far {currencySymbol}{credited.toFixed(2)} of{' '}
          {currencySymbol}{safeNum(invoiceTotal).toFixed(2)}; {currencySymbol}{remaining.toFixed(2)} remains creditable.
        </p>
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">No credit notes against this invoice.</p>
        ) : rows.map(r => (
          <div key={r.id} className="flex items-center justify-between border rounded-md px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono font-medium">{r.invoice_number}</span>
              <Badge variant="outline" className="text-[10px]">{r.status || 'issued'}</Badge>
              <span className="text-muted-foreground">{format(new Date(r.created_at), 'dd/MM/yyyy HH:mm')}</span>
            </div>
            <span className="tabular-nums font-medium text-destructive">
              −{currencySymbol}{Math.abs(safeNum(r.amount_usd)).toFixed(2)}
            </span>
          </div>
        ))}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue credit note against {invoiceNumber}</DialogTitle>
            <DialogDescription>
              Creates a new document in the CN series with a negative amount. The original stays
              exactly as issued. Maximum {currencySymbol}{remaining.toFixed(2)}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Amount ({currencySymbol})</Label>
              <Input type="number" step="0.01" min="0" max={remaining} value={amount}
                     onChange={e => setAmount(e.target.value)} placeholder="0.00" />
            </div>
            <div>
              <Label className="text-xs">Reason</Label>
              <Textarea rows={3} value={reason} onChange={e => setReason(e.target.value)}
                        placeholder="Why is this being credited?" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <SubmitButton busy={busy} stage={stage} onClick={submit}>Issue credit note</SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
