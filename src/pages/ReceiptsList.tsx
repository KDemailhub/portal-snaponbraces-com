import { useState, useEffect } from 'react';
import { formatDate } from '@/lib/utils';
import { formatMoney, formatBase } from '@/lib/money';
import { EmptyState } from '@/components/ui/empty-state';
import { ListSkeleton } from '@/components/ui/list-skeleton';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useUserScope } from '@/hooks/useUserScope';
import { useRole } from '@/hooks/useRole';
import { useNavigate } from '@/lib/router-compat';
import Header from '@/components/Header';
import BillingTabs from '@/components/billing/BillingTabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { format } from 'date-fns';
import { Search, Receipt, FileText, User } from 'lucide-react';
import { ExportMenu } from '@/components/ExportMenu';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import RelationalChip from '@/components/RelationalChip';
import { capped } from '@/lib/query-cap';
import SavedViewsBar from '@/components/SavedViewsBar';
import { useSavedViews } from '@/hooks/useSavedViews';

interface ReceiptRow {
  id: string;
  invoice_id: string;
  amount: number;
  amount_base?: number;
  currency_local?: string;
  fx_rate?: number;
  payment_date: string;
  payment_method: string;
  reference_number: string | null;
  notes: string | null;
  created_at: string;
  invoice_number?: string;
  patient_name?: string;
  patient_id?: string | null;
}

export default function ReceiptsList() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { canAccessPatient } = useUserScope();
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const { openPreview } = useRelationalNav();
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterMethod, setFilterMethod] = useState('all');
  const savedViews = useSavedViews<{ search: string; filterMethod: string }>('receipts');
  const [readError, setReadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;
    const fetch = async () => {
      setReadError(null);
      const { data: recs, error: recsError } = await capped<any>(
        supabase.from('receipts').select('*').eq('is_deleted', false).order('payment_date', { ascending: false }),
        200,
        'ReceiptsList.receipts'
      );
      // Money screen: a refused read must never render as "no receipts".
      if (recsError) { setReadError(readErrorMessage(recsError)); setLoading(false); return; }
      if (!recs) { setReadError('read failed'); setLoading(false); return; }

      // Get invoice details for each receipt
      const invoiceIds = [...new Set(recs.map(r => r.invoice_id))];
      const { data: invoices, error: invError } = await supabase.from('invoices').select('id, invoice_number, patient_name, user_id, patient_id, secondary_user_ids').eq('is_deleted', false).in('id', invoiceIds);
      if (invError) { setReadError(readErrorMessage(invError)); setLoading(false); return; }
      const invoiceMap = new Map((invoices || []).map(i => [i.id, i]));

      let rows: ReceiptRow[] = recs.map(r => {
        const inv = invoiceMap.get(r.invoice_id);
        return {
          ...r,
          invoice_number: inv?.invoice_number || '',
          patient_name: inv?.patient_name || '',
          patient_id: inv?.patient_id ?? null,
        } as ReceiptRow;
      });

      // RBAC: non-admin only sees receipts tied to invoices/patients they can access
      if (!isAdmin) {
        const scopeUid = effectiveUserId || user.id;
        const patientIds = [...new Set((invoices || []).map((i: any) => i.patient_id).filter(Boolean))];
        let accessiblePatientIds = new Set<string>();
        if (patientIds.length > 0) {
          const { data: patients } = await supabase.from('patients')
            .select('id, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id')
            .in('id', patientIds);
          accessiblePatientIds = new Set((patients || []).filter(p => canAccessPatient(p)).map(p => p.id));
        }
        const myInvoiceIds = new Set((invoices || []).filter((i: any) => {
          if (i.user_id === scopeUid) return true;
          const secIds = Array.isArray(i.secondary_user_ids) ? i.secondary_user_ids : [];
          if (secIds.includes(scopeUid)) return true;
          if (i.patient_id && accessiblePatientIds.has(i.patient_id)) return true;
          return false;
        }).map((i: any) => i.id));
        rows = rows.filter(r => myInvoiceIds.has(r.invoice_id));
      }

      setReceipts(rows);
      setLoading(false);
    };
    fetch();
  }, [user, effectiveUserId, isAdmin, canAccessPatient, reloadKey]);

  const filtered = receipts.filter(r => {
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = [
        r.patient_name, r.invoice_number, r.reference_number,
        (r as any).clinic_name, (r as any).lab_name, (r as any).doctor_name, (r as any).company_name,
        (r as any).payer_name,
      ].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filterMethod !== 'all' && r.payment_method !== filterMethod) return false;
    return true;
  });

  const totalAmount = filtered.reduce((s, r) => s + (r.amount_base ?? r.amount), 0);

  return (
    <div className="min-h-screen bg-background">
      <Header title="Receipts" />
      <BillingTabs />
      <main className="container mx-auto px-4 py-6">
        <Card className="mb-6">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider">Total Collected</p>
              <p className="text-2xl font-bold">{formatBase(totalAmount)}</p>
            </div>
            <Badge variant="outline">{filtered.length} receipts</Badge>
          </CardContent>
        </Card>

        <div className="mb-2">
          <SavedViewsBar
            views={savedViews.views}
            activeView={savedViews.activeView}
            currentFilters={{ search, filterMethod }}
            onApply={(v) => { savedViews.setActive(v.id); setSearch(String(v.filters.search ?? '')); setFilterMethod(String(v.filters.filterMethod ?? 'all')); }}
            onSave={(name) => savedViews.saveView(name, { search, filterMethod })}
            onDelete={savedViews.deleteView}
            onClear={() => { savedViews.setActive(null); setSearch(''); setFilterMethod('all'); }}
          />
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search receipts..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Select value={filterMethod} onValueChange={setFilterMethod}>
            <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Methods</SelectItem>
              <SelectItem value="cash">Cash</SelectItem>
              <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
              <SelectItem value="upi">UPI</SelectItem>
              <SelectItem value="card">Card</SelectItem>
              <SelectItem value="cheque">Cheque</SelectItem>
            </SelectContent>
          </Select>
          <ExportMenu title="Receipts" rows={filtered} columns={[
            { key: 'patient_name', label: 'Project' }, { key: 'invoice_number', label: 'Invoice #' },
            { key: 'amount', label: 'Amount' }, { key: 'payment_method', label: 'Method' },
            { key: 'payment_date', label: 'Paid On' }, { key: 'reference_number', label: 'Reference' },
          ]} />
        </div>

        {loading ? <ListSkeleton /> : readError ? (
          <ReadFailure what="receipts" detail={readError} onRetry={() => { setLoading(true); setReloadKey(k => k + 1); }} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Receipt} title="No receipts found" description="Receipts appear here once payments are recorded." />
        ) : (
          <div className="space-y-2">
            {filtered.map(rec => (
              <Card key={rec.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-3 flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0 cursor-pointer" onClick={() => navigate(`/billing/${rec.invoice_id}?view=true`)}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{rec.patient_name}</span>
                      <span className="text-[10px] font-mono text-muted-foreground">{rec.invoice_number}</span>
                      <Badge variant="outline" className="text-[10px]">{rec.payment_method.replace('_', ' ')}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1 flex-wrap">
                      <span>{formatDate(rec.payment_date)}</span>
                      {rec.reference_number && <span>• Ref: {rec.reference_number}</span>}
                      <RelationalChip
                        type="invoice"
                        id={rec.invoice_id}
                        label={rec.invoice_number ? `#${rec.invoice_number}` : 'Invoice'}
                        className="text-[9px] h-4 px-1"
                      />
                      {rec.patient_id && (
                        <RelationalChip
                          type="patient"
                          id={rec.patient_id}
                          label={rec.patient_name || 'Project'}
                          className="text-[9px] h-4 px-1"
                        />
                      )}
                    </div>
                  </div>
                  <span className="font-bold text-sm text-success shrink-0">{formatMoney(rec.amount, rec.currency_local || 'USD')}</span>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
