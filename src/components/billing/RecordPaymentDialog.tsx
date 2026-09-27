/**
 * RecordPaymentDialog — quick part-payment entry from any invoice row.
 *
 * Keeps the invoice context visible (number, total, balance) while letting
 * the user log a payment in seconds. Used from the BillingList kebab menu
 * and from the invoice detail header.
 */
import { useState, useEffect } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { recordReceipt } from '@/services/billing';
import { formatMoney, safeNum, round2, PAYMENT_METHODS } from '@/lib/money';
import { useRole } from '@/hooks/useRole';
import { canRecordPayment } from '@/lib/billing-permissions';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard, useIdempotencyKey } from '@/lib/submit-guard';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  invoice: {
    id: string;
    invoice_number?: string | null;
    display_id?: string | null;
    amount_usd: number;
    balance_due: number;
    currency_local?: string | null;
    status: string;
    patient_id?: string | null;
    patient_name?: string | null;
  } | null;
  onRecorded?: () => void;
}


export default function RecordPaymentDialog({ open, onOpenChange, invoice, onRecorded }: Props) {
  const { role } = useRole();
  const allowed = canRecordPayment(role);
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  // Money write: synchronous in-flight guard + a per-attempt idempotency key the
  // database enforces, so a double click cannot post two receipts.
  const { busy: saving, stage, run } = useSubmitGuard();
  const { key: idemKey, rotate: rotateKey } = useIdempotencyKey(open ? invoice?.id : null);

  useEffect(() => {
    if (open && invoice) {
      const due = Math.max(0, safeNum(invoice.balance_due));
      setAmount(due ? String(due) : '');
      setPaymentDate(format(new Date(), 'yyyy-MM-dd'));
      setMethod('cash');
      setReference('');
      setNotes('');
    }
  }, [open, invoice]);

  if (!invoice) return null;

  const currency = invoice.currency_local || 'USD';
  const balance = safeNum(invoice.balance_due);
  const total = safeNum(invoice.amount_usd);

  const submit = async () => {
    if (!allowed) { toast.error('You do not have permission to record payments'); return; }
    // Receipts and balances are numeric(14,2) in the database — round here so
    // the recorded receipt and the resulting balance agree to the paisa.
    const amt = round2(amount);
    if (amt <= 0) { toast.error('Enter a payment amount'); return; }
    if (PAYMENT_METHODS.find(m => m.value === method)?.refRequired && !reference.trim()) { toast.error('Enter the transaction code for this payment'); return; }
    await run(async () => {
      const newBalance = Math.max(0, round2(balance - amt));
      const overpaid = round2(balance - amt); // negative means credit
      const finalBalance = overpaid < 0 ? overpaid : newBalance;
      const newStatus = finalBalance <= 0 ? 'paid' : 'partially_paid';
      const res = await recordReceipt({
        invoiceId: invoice.id,
        patientId: invoice.patient_id ?? null,
        amount: amt,
        paymentDate,
        paymentMethod: method,
        referenceNumber: reference || null,
        notes: notes || null,
        idempotencyKey: idemKey,
        invoiceUpdate: { status: newStatus, balance_due: finalBalance, is_locked: newStatus === 'paid' },
        previousStatus: invoice.status,
        invoiceNumber: invoice.invoice_number || undefined,
      });
      if (!res.saved) { toast.error(res.error || 'Failed to record payment'); return; }
      rotateKey();
      toast.success(`Payment of ${formatMoney(amt, currency)} recorded`);
      onOpenChange(false);
      onRecorded?.();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record Payment</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-md border bg-muted/30 p-3 text-xs space-y-1">
            <div className="flex justify-between"><span className="text-muted-foreground">Invoice</span><span className="font-mono">{invoice.invoice_number || invoice.display_id || invoice.id.slice(0, 8)}</span></div>
            {invoice.patient_name && <div className="flex justify-between"><span className="text-muted-foreground">Project</span><span>{invoice.patient_name}</span></div>}
            <div className="flex justify-between"><span className="text-muted-foreground">Total</span><span className="text-foreground font-medium">{formatMoney(total, currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Balance Due</span><span className="text-destructive font-medium">{formatMoney(balance, currency)}</span></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Amount ({currency})</Label>
              <Input type="number" step="0.01" inputMode="decimal" className="h-8 text-sm text-foreground bg-background" value={amount} onChange={e => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Date</Label>
              <Input type="date" className="h-8 text-sm text-foreground bg-background" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Method</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{PAYMENT_METHODS.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Reference{PAYMENT_METHODS.find(m => m.value === method)?.refRequired ? ' (required)' : ' (optional)'}</Label>
              <Input className="h-8 text-sm text-foreground bg-background" placeholder={PAYMENT_METHODS.find(m => m.value === method)?.refHint || 'Txn / cheque #'} value={reference} onChange={e => setReference(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Notes (optional)</Label>
            <Textarea rows={2} className="text-sm text-foreground bg-background" value={notes} onChange={e => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <SubmitButton size="sm" busy={saving} stage={stage} onClick={submit} disabled={!amount}>Record Payment</SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}