/**
 * PatientLedgerRail — sticky right-side billing summary on the patient
 * clinical hub. Desktop only. Read-only; links into the full Billing pages.
 */
import { useEffect, useState } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { Link } from '@/lib/router-compat';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { BookOpen, ExternalLink, Receipt, Clock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { formatMoney, safeNum } from '@/lib/money';
import { format } from 'date-fns';

interface InvoiceRow {
  id: string;
  invoice_number: string | null;
  amount_usd: number;
  balance_due: number;
  status: string;
  created_at: string;
  currency_local: string | null;
  awaiting_reception?: boolean;
}
interface ReceiptRow {
  id: string;
  amount: number;
  payment_date: string;
  payment_method: string;
}

export default function PatientLedgerRail({ patientId }: { patientId: string }) {
  const [loading, setLoading] = useState(true);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data: inv } = await supabase
        .from('invoices')
        .select('id, invoice_number, amount_usd, balance_due, status, created_at, currency_local, awaiting_reception')
        .eq('patient_id', patientId)
        .eq('is_deleted', false)
        .or(EXCLUDE_ESTIMATES)
        .order('created_at', { ascending: false })
        .limit(50);
      const invRows = (inv as any[] | null) || [];
      const ids = invRows.map(i => i.id);
      const { data: recs } = ids.length
        ? await supabase.from('receipts').select('id, amount, payment_date, payment_method, invoice_id').eq('is_deleted', false).in('invoice_id', ids).order('payment_date', { ascending: false }).limit(10)
        : { data: [] as any[] };
      if (cancelled) return;
      setInvoices(invRows);
      setReceipts((recs as any[]) || []);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [patientId]);

  const currency = invoices[0]?.currency_local || 'USD';
  const totalBilled = invoices.reduce((s, i) => s + safeNum(i.amount_usd), 0);
  const totalPaid = receipts.reduce((s, r) => s + safeNum(r.amount), 0);
  const outstanding = invoices.reduce((s, i) => s + safeNum(i.balance_due), 0);
  const pendingReception = invoices.filter(i => i.awaiting_reception && i.status === 'draft').length;

  return (
    <Card className="sticky top-4">
      <CardContent className="p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold"><BookOpen className="w-3.5 h-3.5 text-primary" /> Ledger</div>
          <Link to={`/billing?patientId=${patientId}`}>
            <Button variant="ghost" size="icon" className="h-6 w-6"><ExternalLink className="w-3 h-3" /></Button>
          </Link>
        </div>

        {loading ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading…</p>
        ) : (
          <>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between"><span className="text-muted-foreground">Billed</span><span className="text-foreground font-medium tabular-nums whitespace-nowrap">{formatMoney(totalBilled, currency)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Paid</span><span className="text-success font-medium tabular-nums whitespace-nowrap">{formatMoney(totalPaid, currency)}</span></div>
              <div className="flex justify-between font-semibold"><span>Outstanding</span><span className={`tabular-nums whitespace-nowrap ${outstanding > 0 ? 'text-destructive' : 'text-foreground'}`}>{formatMoney(outstanding, currency)}</span></div>
            </div>

            {pendingReception > 0 && (
              <Link to={`/billing?status=draft&awaiting=1`} className="block">
                <Badge className="w-full justify-between text-[10px] bg-warning/15 text-warning hover:bg-warning">
                  <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> Pending invoicing</span>
                  <span>{pendingReception}</span>
                </Badge>
              </Link>
            )}

            <Separator />

            <div className="space-y-1.5">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Recent Invoices</p>
              {invoices.length === 0 ? (
                <p className="text-xs text-muted-foreground">No invoices yet.</p>
              ) : invoices.slice(0, 4).map(inv => (
                <Link key={inv.id} to={`/billing/${inv.id}?view=true`} className="block">
                  <div className="flex items-center justify-between text-xs p-1.5 rounded hover:bg-accent">
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] truncate">{inv.invoice_number || inv.id.slice(0, 8)}</p>
                      <p className="text-[10px] text-muted-foreground">{format(new Date(inv.created_at), 'dd/MM/yyyy')}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-foreground font-medium tabular-nums whitespace-nowrap">{formatMoney(inv.amount_usd, inv.currency_local || 'USD')}</p>
                      <Badge variant="outline" className="text-[9px]">{inv.status}</Badge>
                    </div>
                  </div>
                </Link>
              ))}
            </div>

            {receipts.length > 0 && (
              <>
                <Separator />
                <div className="space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Recent Payments</p>
                  {receipts.slice(0, 3).map(r => (
                    <div key={r.id} className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground flex items-center gap-1"><Receipt className="w-3 h-3" /> {r.payment_method}</span>
                      <span className="text-success font-medium tabular-nums whitespace-nowrap">{formatMoney(safeNum(r.amount), currency)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}