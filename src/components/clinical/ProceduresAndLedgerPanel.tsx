/**
 * ProceduresAndLedgerPanel — merges the old "Execution" sub-tab with the
 * reconciliation ledger into a single workflow surface.
 *
 * Contains (top → bottom):
 *   1. Billing context strip — totals + open-invoice rows for this patient,
 *      with role-gated kebab actions (View / Edit / Record Payment / Delete).
 *   2. Procedure execution list (reuses ProcedureExecutionInline), including
 *      the new ad-hoc add row so follow-up visits don't require a plan.
 *   3. Reconciliation ledger (reuses PatientNotesLedger) for free-text
 *      comments and the auto-generated audit stream.
 */
import { lazy, Suspense, useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { MoreVertical, Eye, Pencil, Receipt as ReceiptIcon, Trash2, Printer, ExternalLink } from 'lucide-react';
import { formatMoney, formatBase } from '@/lib/money';
import { format } from 'date-fns';
import { useRole } from '@/hooks/useRole';
import {
  canEditInvoice, canRecordPayment, canDeleteInvoice, canPrintInvoice,
} from '@/lib/billing-permissions';
import { softDeleteInvoice } from '@/services/billing';
import { toast } from 'sonner';
import RecordPaymentDialog from '@/components/billing/RecordPaymentDialog';
import ProcedureExecutionInline from './ProcedureExecutionInline';

const PatientNotesLedger = lazy(() => import('@/components/PatientNotesLedger'));

interface InvoiceRow {
  id: string;
  invoice_number: string | null;
  display_id: string | null;
  amount_usd: number;
  amount_base: number;
  balance_due: number;
  currency_local: string;
  exchange_rate: number;
  status: string;
  created_at: string;
  patient_id: string | null;
  patient_name: string | null;
  awaiting_reception: boolean;
}

interface Props {
  patientId: string;
  patientName?: string;
  onProcedureChange?: () => void;
}

const STATUS_COLOR: Record<string, string> = {
  draft: 'bg-muted text-muted-foreground',
  sent: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  partially_paid: 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
  paid: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  overdue: 'bg-destructive/10 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
};

export default function ProceduresAndLedgerPanel({ patientId, patientName, onProcedureChange }: Props) {
  const navigate = useNavigate();
  const { role } = useRole();
  const allowEdit    = canEditInvoice(role);
  const allowPayment = canRecordPayment(role);
  const allowDelete  = canDeleteInvoice(role);
  const allowPrint   = canPrintInvoice(role);

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [paymentTarget, setPaymentTarget] = useState<InvoiceRow | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('invoices')
      .select('id, invoice_number, display_id, amount_usd, amount_base, balance_due, currency_local, exchange_rate, status, created_at, patient_id, patient_name, awaiting_reception')
      .eq('patient_id', patientId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(20);
    setInvoices((data || []) as any);
    setLoading(false);
  }, [patientId]);

  useEffect(() => { load(); }, [load]);

  // Realtime — refresh whenever an invoice or receipt for this patient changes.
  useEffect(() => {
    const ch = supabase.channel(`pal-invoices-${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices', filter: `patient_id=eq.${patientId}` }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'receipts' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [patientId, load]);

  const totals = invoices.reduce((acc, i) => {
    acc.billed += i.amount_base ?? i.amount_usd ?? 0;
    if (i.status === 'paid') acc.paid += i.amount_base ?? i.amount_usd ?? 0;
    const r = i.exchange_rate || 1;
    const bal = i.balance_due || 0;
    acc.balance += r === 1 ? bal : bal / r;
    if (['sent', 'partially_paid', 'overdue', 'draft'].includes(i.status) && bal > 0) acc.openCount += 1;
    return acc;
  }, { billed: 0, paid: 0, balance: 0, openCount: 0 });

  const handleDelete = async (inv: InvoiceRow) => {
    if (!confirm(`Delete invoice ${inv.invoice_number || inv.display_id || ''}? It will move to Archives.`)) return;
    const res = await softDeleteInvoice(inv.id, { patientId: inv.patient_id, invoiceNumber: inv.invoice_number || undefined });
    if (!res.saved) { toast.error(res.error || 'Failed to delete invoice'); return; }
    toast.success('Invoice deleted');
    load();
  };

  return (
    <div className="space-y-3">
      {/* Billing strip */}
      <div className="rounded-md border bg-card">
        <div className="px-3 py-2 flex items-center justify-between gap-2 border-b">
          <p className="text-xs font-semibold flex items-center gap-1.5"><ReceiptIcon className="w-3.5 h-3.5" /> Billing for this project</p>
          <Button size="sm" variant="ghost" className="h-6 text-[10px] gap-1"
            onClick={() => navigate(`/billing?project=${encodeURIComponent(patientName || '')}`)}>
            All invoices <ExternalLink className="w-3 h-3" />
          </Button>
        </div>
        <div className="grid grid-cols-4 gap-2 px-3 py-2 text-center">
          <div><p className="text-[9px] text-muted-foreground uppercase tracking-wider">Billed</p><p className="text-sm font-bold">{formatBase(totals.billed)}</p></div>
          <div><p className="text-[9px] text-muted-foreground uppercase tracking-wider">Paid</p><p className="text-sm font-bold text-green-600">{formatBase(totals.paid)}</p></div>
          <div><p className="text-[9px] text-muted-foreground uppercase tracking-wider">Balance</p><p className={`text-sm font-bold ${totals.balance > 0 ? 'text-destructive' : totals.balance < 0 ? 'text-blue-600' : ''}`}>{formatBase(totals.balance)}</p></div>
          <div><p className="text-[9px] text-muted-foreground uppercase tracking-wider">Open</p><p className="text-sm font-bold">{totals.openCount}</p></div>
        </div>
        <div className="px-2 pb-2 space-y-1">
          {loading ? (
            <Skeleton className="h-10 w-full" />
          ) : invoices.length === 0 ? (
            <p className="text-[10px] text-muted-foreground text-center py-2">No invoices yet. Add a procedure below and click "Invoice" to send a draft to reception.</p>
          ) : (
            invoices.slice(0, 6).map(inv => (
              <div key={inv.id} className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 bg-background">
                <button className="flex-1 min-w-0 text-left" onClick={() => navigate(`/billing/${inv.id}?view=true`)}>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-[10px]">{inv.invoice_number || inv.display_id || inv.id.slice(0, 8)}</span>
                    <Badge className={`text-[9px] ${STATUS_COLOR[inv.status] || 'bg-muted text-muted-foreground'}`}>{inv.status.replace('_', ' ')}</Badge>
                    {inv.awaiting_reception && inv.status === 'draft' && (
                      <Badge variant="outline" className="text-[9px]">Pending reception</Badge>
                    )}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {formatMoney(inv.amount_usd, inv.currency_local || 'USD')} · {format(new Date(inv.created_at), 'dd/MM/yyyy')}
                    {inv.balance_due > 0 && <span className="text-destructive"> · Bal {formatMoney(inv.balance_due, inv.currency_local || 'USD')}</span>}
                  </div>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0"><MoreVertical className="w-3 h-3" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}?view=true`)}><Eye className="w-3 h-3 mr-2" /> View</DropdownMenuItem>
                    {allowEdit && <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}`)}><Pencil className="w-3 h-3 mr-2" /> Edit</DropdownMenuItem>}
                    {allowPayment && inv.status !== 'paid' && inv.status !== 'cancelled' && (
                      <DropdownMenuItem onClick={() => setPaymentTarget(inv)}>
                        <ReceiptIcon className="w-3 h-3 mr-2" /> Record Payment
                      </DropdownMenuItem>
                    )}
                    {allowPrint && (
                      <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}?view=true&print=1`)}>
                        <Printer className="w-3 h-3 mr-2" /> Print
                      </DropdownMenuItem>
                    )}
                    {allowDelete && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => handleDelete(inv)}>
                          <Trash2 className="w-3 h-3 mr-2" /> Delete
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Execution list + ad-hoc add */}
      <div className="rounded-md border bg-card">
        <ProcedureExecutionInline
          patientId={patientId}
          patientName={patientName}
          embedded
          onBillingUpdate={() => { onProcedureChange?.(); load(); }}
        />
      </div>

      {/* Reconciliation ledger */}
      <div className="rounded-md border bg-card p-3">
        <Suspense fallback={<Skeleton className="h-32 w-full" />}>
          <PatientNotesLedger patientId={patientId} embedded />
        </Suspense>
      </div>

      <RecordPaymentDialog
        open={!!paymentTarget}
        onOpenChange={(v) => { if (!v) setPaymentTarget(null); }}
        invoice={paymentTarget as any}
        onRecorded={() => { setPaymentTarget(null); load(); }}
      />
    </div>
  );
}