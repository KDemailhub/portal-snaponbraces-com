import { useState, useEffect, useMemo } from 'react';
import { formatDate } from '@/lib/utils';
import { formatMoney, formatBase } from '@/lib/money';
import { EmptyState } from '@/components/ui/empty-state';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

import { ListSkeleton } from '@/components/ui/list-skeleton';

import { toast } from 'sonner';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { canEditInvoice, canRecordPayment, canDeleteInvoice } from '@/lib/billing-permissions';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import BillingTabs from '@/components/billing/BillingTabs';
import UnbilledRegister from '@/components/billing/UnbilledRegister';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
import { format } from 'date-fns';
import { Search, CreditCard, ArrowUpDown, Plus, TrendingUp, CheckCircle, Clock, AlertCircle, BookOpen, Trash2, LayoutGrid, List } from 'lucide-react';
import { MoreVertical, Eye, Pencil, Receipt as ReceiptIcon } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import RecordPaymentDialog from '@/components/billing/RecordPaymentDialog';
import IssueInvoiceMenuItem from '@/components/billing/IssueInvoiceMenuItem';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import { RelationalChip } from '@/components/RelationalChip';
import SavedViewsBar from '@/components/SavedViewsBar';
import { useSavedViews } from '@/hooks/useSavedViews';
import { ExportMenu } from '@/components/ExportMenu';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { capped } from '@/lib/query-cap';
import PageQuickFab from '@/components/PageQuickFab';

type SortOption = 'date_desc' | 'date_asc' | 'amount_asc' | 'amount_desc' | 'name_az' | 'name_za';

interface InvoiceRow {
  id: string;
  patient_name: string;
  patient_id: string | null;
  amount_usd: number;        // local-currency total (legacy column name)
  amount_base: number;       // USD snapshot, frozen at save
  currency_local: string;    // e.g. "USD", "INR"
  exchange_rate: number;     // local → USD, frozen at save
  balance_due: number;
  status: string;
  created_at: string;
  type: string;
  display_id?: string;
  invoice_number?: string;
  due_date?: string;
  case_request_id?: string;
  client_entity_name?: string;
  clinic_name?: string;
  lab_name?: string;
  company_name?: string;
  doctor_name?: string;
  awaiting_reception?: boolean;
}

export default function BillingList() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin, role } = useRole();
  const allowEdit    = canEditInvoice(role);
  const allowPayment = canRecordPayment(role);
  const allowDelete  = canDeleteInvoice(role);
  const { canAccessPatient } = useUserScope();
  const navigate = useNavigate();
  const { openPreview } = useRelationalNav();
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);

  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [searchParams] = useSearchParams();
  const [filterStatus, setFilterStatus] = useState(searchParams.get('status') ?? 'all');
  useEffect(() => { setFilterStatus(searchParams.get('status') ?? 'all'); }, [searchParams]);
  const awaitingParam = searchParams.get('awaiting') === '1';
  const [showAwaitingOnly, setShowAwaitingOnly] = useState(awaitingParam);
  useEffect(() => { setShowAwaitingOnly(searchParams.get('awaiting') === '1'); }, [searchParams]);
  const [filterClinic, setFilterClinic] = useState('all');
  const [filterLab, setFilterLab] = useState('all');
  const [filterCompany, setFilterCompany] = useState('all');
  const [filterDoctor, setFilterDoctor] = useState('all');
  const [filterProject, setFilterProject] = useState('all');

  /** Saved filter sets for this register — per user, local, purely a view aid. */
  type InvoiceViewFilters = {
    status: string; clinic: string; lab: string; company: string; doctor: string; project: string; sort: string;
  };
  const currentViewFilters: InvoiceViewFilters = {
    status: filterStatus, clinic: filterClinic, lab: filterLab, company: filterCompany,
    doctor: filterDoctor, project: filterProject, sort: sortBy,
  };
  const savedViews = useSavedViews<InvoiceViewFilters>('invoices');
  const applyViewFilters = (f: Partial<InvoiceViewFilters>) => {
    if (f.status) setFilterStatus(f.status);
    if (f.clinic) setFilterClinic(f.clinic);
    if (f.lab) setFilterLab(f.lab);
    if (f.company) setFilterCompany(f.company);
    if (f.doctor) setFilterDoctor(f.doctor);
    if (f.project) setFilterProject(f.project);
    if (f.sort) setSortBy(f.sort as SortOption);
  };
  const [ledgerPatient, setLedgerPatient] = useState<{ name: string; id: string } | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [paymentDialogInvoice, setPaymentDialogInvoice] = useState<InvoiceRow | null>(null);

  // Entity lists for filters
  const [clinics, setClinics] = useState<string[]>([]);
  const [labs, setLabs] = useState<string[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [doctors, setDoctors] = useState<string[]>([]);

  const deleteInvoice = (id: string) => {
    setDeleteTargetId(id);
    setDeleteConfirmOpen(true);
  };
  const doDeleteInvoice = async () => {
    if (!deleteTargetId) return;
    const inv = invoices.find(i => i.id === deleteTargetId);
    const { softDeleteInvoice } = await import('@/services/billing');
    const res = await softDeleteInvoice(deleteTargetId, { patientId: (inv as any)?.patient_id ?? null, invoiceNumber: (inv as any)?.invoice_number });
    if (!res.saved) { toast.error(res.error || 'Failed to delete invoice'); return; }
    setInvoices(prev => prev.filter(i => i.id !== deleteTargetId));
    toast.success('Invoice deleted');
    setDeleteConfirmOpen(false);
    setDeleteTargetId(null);
  };

  // Bumped by realtime to re-run fetchData when invoices/receipts change.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;
    const fetchData = async () => {
      // Fetch entities for filter dropdowns
      const { data: entities } = await supabase.from('settings_entities').select('entity_type, entity_name').eq('is_deleted', false);
      if (entities) {
        setClinics([...new Set(entities.filter(e => e.entity_type === 'clinic').map(e => e.entity_name))]);
        setLabs([...new Set(entities.filter(e => e.entity_type === 'lab').map(e => e.entity_name))]);
        setCompanies([...new Set(entities.filter(e => e.entity_type === 'company').map(e => e.entity_name))]);
        setDoctors([...new Set(entities.filter(e => e.entity_type === 'doctor').map(e => e.entity_name))]);
      }

      // Fetch invoices (capped to 200; warn in dev if truncated)
      const { data, error: invError } = await capped<any>(
        // Estimates live in their own register (/billing/estimates) — they are
        // not money yet, so they must not skew invoice KPIs here.
        supabase.from('invoices').select('id, patient_name, patient_id, amount_usd, amount_base, currency_local, exchange_rate, balance_due, status, created_at, type, display_id, invoice_number, due_date, case_request_id, is_deleted, user_id, secondary_user_ids, client_details, awaiting_reception')
          .eq('is_deleted', false).or('type.is.null,type.neq.estimate').order('created_at', { ascending: false }),
        200,
        'BillingList.invoices'
      );
      // Money read: a failure must never render as "No invoices found", because
      // an empty register reads as "nothing is owed".
      if (invError) { setReadError(readErrorMessage(invError)); setLoading(false); return; }
      setReadError(null);


      // Build patient lookup for entity fields
      const patientIds = [...new Set((data || []).filter((d: any) => d.patient_id).map((d: any) => d.patient_id))];
      let patientEntityMap: Record<string, { clinic_name?: string; lab_name?: string; company_name?: string }> = {};
      if (patientIds.length > 0) {
        const { data: patients } = await supabase.from('patients')
          .select('id, clinic_name, lab_name, company_name, doctor_name, user_id, primary_user_id, secondary_user_id')
          .in('id', patientIds);
        (patients || []).forEach(p => {
          (patientEntityMap as any)[p.id] = { clinic_name: p.clinic_name || undefined, lab_name: p.lab_name || undefined, company_name: p.company_name || undefined, doctor_name: (p as any).doctor_name || undefined };
        });
      }

      let rows: InvoiceRow[] = (data || []).map((d: any) => {
        const pe = d.patient_id ? patientEntityMap[d.patient_id] : {};
        return {
          id: d.id, patient_name: d.patient_name, patient_id: d.patient_id,
          amount_usd: d.amount_usd, amount_base: d.amount_base ?? d.amount_usd,
          currency_local: d.currency_local || 'USD', exchange_rate: d.exchange_rate ?? 1,
          balance_due: d.balance_due || 0, status: d.status,
          created_at: d.created_at, type: d.type || 'invoice',
          display_id: d.display_id, invoice_number: d.invoice_number, due_date: d.due_date,
          case_request_id: d.case_request_id,
          client_entity_name: d.client_details?.name || null,
          clinic_name: pe?.clinic_name || d.client_details?.clinic_name || undefined,
          lab_name: pe?.lab_name || d.client_details?.lab_name || undefined,
          company_name: pe?.company_name || d.client_details?.company_name || undefined,
          doctor_name: (pe as any)?.doctor_name || d.client_details?.doctor_name || undefined,
          awaiting_reception: !!d.awaiting_reception,
          user_id: d.user_id,
          secondary_user_ids: d.secondary_user_ids,
        };
      });

      if (!isAdmin) {
        const scopeUserId = effectiveUserId || user.id;
        const { data: myAssignments } = await supabase.from('user_assignments')
          .select('assignment_type, assignment_value')
          .eq('user_id', scopeUserId);
        const myEntityValues = new Set((myAssignments || []).map(a => a.assignment_value));

        const uniqueIds = [...new Set(rows.filter((r: any) => r.patient_id).map((r: any) => r.patient_id))];
        let accessibleIds = new Set<string>();
        if (uniqueIds.length > 0) {
          const { data: patients } = await supabase.from('patients')
            .select('id, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id')
            .in('id', uniqueIds);
          accessibleIds = new Set((patients || []).filter(p => canAccessPatient(p)).map(p => p.id));
        }
        rows = rows.filter((r: any) => {
          if (r.status === 'draft') return false;
          if (r.user_id === scopeUserId) return true;
          if (r.patient_id && accessibleIds.has(r.patient_id)) return true;
          const secIds = Array.isArray(r.secondary_user_ids) ? r.secondary_user_ids : [];
          if (secIds.includes(scopeUserId)) return true;
          if (r.client_entity_name && myEntityValues.has(r.client_entity_name)) return true;
          return false;
        });
      }

      setInvoices(rows);
      setLoading(false);
    };
    fetchData();
  }, [user, effectiveUserId, isAdmin, canAccessPatient, reloadKey]);

  // P1 (Audit 2.1): coarse realtime on invoices + receipts. We just bump a
  // reload key (debounced) instead of patching rows in place, so derived KPI
  // totals stay consistent. Mounted once for the list page lifetime.
  useEffect(() => {
    if (!user) return;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const bump = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => setReloadKey((k) => k + 1), 600);
    };
    const ch = supabase
      .channel('billing-list-stream')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'receipts' }, bump)
      .subscribe();
    return () => {
      if (pending) clearTimeout(pending);
      supabase.removeChannel(ch);
    };
  }, [user]);

  const kpis = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thisMonth = invoices.filter(i => new Date(i.created_at) >= monthStart);
    const totalBilled = thisMonth.reduce((s, i) => s + (i.amount_base || 0), 0);
    const collected = thisMonth.filter(i => i.status === 'paid').reduce((s, i) => s + (i.amount_base || 0), 0);
    // outstanding balance is in invoice's local currency; convert to base.
    // exchange_rate convention: 1 USD = N local, so USD = local / rate.
    const outstanding = invoices.filter(i => ['sent', 'partially_paid'].includes(i.status))
      .reduce((s, i) => {
        const r = i.exchange_rate || 1;
        const bal = i.balance_due || 0;
        return s + (r === 1 ? bal : bal / r);
      }, 0);
    const overdue = invoices.filter(i => i.status === 'overdue' || (i.status === 'sent' && i.due_date && new Date(i.due_date) < now)).length;
    return { totalBilled, collected, outstanding, overdue };
  }, [invoices]);

  // Unique project names for filter
  const projectNames = useMemo(() => [...new Set(invoices.map(i => i.patient_name))].sort(), [invoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let result = invoices.filter(i => {
      if (!q) return true;
      const hay = [
        i.patient_name,
        i.invoice_number,
        i.display_id,
        i.clinic_name,
        i.lab_name,
        i.company_name,
        i.doctor_name,
        i.client_entity_name,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
    if (filterStatus !== 'all') result = result.filter(i => i.status === filterStatus);
    if (showAwaitingOnly) result = result.filter(i => i.awaiting_reception && i.status === 'draft');
    if (filterClinic !== 'all') result = result.filter(i => i.clinic_name === filterClinic);
    if (filterLab !== 'all') result = result.filter(i => i.lab_name === filterLab);
    if (filterCompany !== 'all') result = result.filter(i => i.company_name === filterCompany);
    if (filterDoctor !== 'all') result = result.filter(i => i.doctor_name === filterDoctor);
    if (filterProject !== 'all') result = result.filter(i => i.patient_name === filterProject);
    result.sort((a, b) => {
      switch (sortBy) {
        case 'amount_asc': return a.amount_usd - b.amount_usd;
        case 'amount_desc': return b.amount_usd - a.amount_usd;
        case 'name_az': return a.patient_name.localeCompare(b.patient_name);
        case 'name_za': return b.patient_name.localeCompare(a.patient_name);
        case 'date_asc': return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        default: return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
    return result;
  }, [invoices, search, sortBy, filterStatus, filterClinic, filterLab, filterCompany, filterDoctor, filterProject, showAwaitingOnly]);

  const pendingReceptionCount = useMemo(
    () => invoices.filter(i => i.awaiting_reception && i.status === 'draft').length,
    [invoices],
  );

  const ledgerInvoices = ledgerPatient ? invoices.filter(i => i.patient_id === ledgerPatient.id || i.patient_name === ledgerPatient.name) : [];

  const statusColor = (s: string) => {
    const map: Record<string, string> = {
      draft: 'bg-muted text-muted-foreground', sent: 'bg-info/10 text-info',
      partially_paid: 'bg-warning/10 text-warning',
      paid: 'bg-success/10 text-success',
      overdue: 'bg-destructive/10 text-destructive', cancelled: 'bg-muted text-muted-foreground',
    };
    return map[s] || 'bg-muted text-muted-foreground';
  };

  const exportColumns = [
    { key: 'invoice_number' as const, label: 'Invoice #' },
    { key: 'patient_name' as const, label: 'Project' },
    { key: 'amount_usd' as const, label: 'Amount', format: (v: unknown) => Number(v ?? 0).toFixed(2) },
    { key: 'balance_due' as const, label: 'Balance', format: (v: unknown) => Number(v ?? 0).toFixed(2) },
    { key: 'status' as const, label: 'Status' },
    { key: 'created_at' as const, label: 'Date', format: (v: unknown) => format(new Date(String(v)), 'yyyy-MM-dd') },
    { key: 'due_date' as const, label: 'Due' },
    { key: 'clinic_name' as const, label: 'Clinic' },
    { key: 'lab_name' as const, label: 'Lab' },
  ];

  const hasActiveFilters = filterClinic !== 'all' || filterLab !== 'all' || filterCompany !== 'all' || filterDoctor !== 'all' || filterProject !== 'all';

  const clearEntityFilters = () => {
    setFilterClinic('all');
    setFilterLab('all');
    setFilterCompany('all');
    setFilterDoctor('all');
    setFilterProject('all');
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="Billing" />
      <BillingTabs />
      <main className="container mx-auto px-4 py-6">
        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setFilterStatus('all')}>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-info/10 flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-info" />
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Total Billed</p>
                <p className="text-lg font-bold">{formatBase(kpis.totalBilled)}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setFilterStatus('paid')}>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-success/10 flex items-center justify-center">
                <CheckCircle className="w-5 h-5 text-success" />
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Collected</p>
                <p className="text-lg font-bold">{formatBase(kpis.collected)}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setFilterStatus('sent')}>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-warning/10 flex items-center justify-center">
                <Clock className="w-5 h-5 text-warning" />
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Outstanding</p>
                <p className="text-lg font-bold">{formatBase(kpis.outstanding)}</p>
              </div>
            </CardContent>
          </Card>
          <Card className={`cursor-pointer hover:shadow-md transition-shadow ${kpis.overdue > 0 ? 'ring-1 ring-destructive/30' : ''}`} onClick={() => setFilterStatus('overdue')}>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-destructive/10 flex items-center justify-center">
                <AlertCircle className="w-5 h-5 text-destructive" />
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Overdue</p>
                <p className="text-lg font-bold">{kpis.overdue}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Performed but unbilled — the procedure → invoice bridge */}
        <div className="mb-6">
          <UnbilledRegister onBilled={() => setReloadKey(k => k + 1)} />
        </div>

        {/* Saved views */}
        <div className="mb-2">
          <SavedViewsBar
            views={savedViews.views}
            activeView={savedViews.activeView}
            currentFilters={currentViewFilters}
            onApply={(v) => { savedViews.setActive(v.id); applyViewFilters(v.filters); }}
            onSave={(name) => savedViews.saveView(name, currentViewFilters)}
            onDelete={savedViews.deleteView}
            onClear={() => { savedViews.setActive(null); clearEntityFilters(); setFilterStatus('all'); }}
          />
        </div>

        {/* Controls */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-2">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search project or invoice #..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                {isAdmin && <SelectItem value="draft">Draft</SelectItem>}
                <SelectItem value="sent">Sent</SelectItem>
                <SelectItem value="partially_paid">Partially Paid</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={v => setSortBy(v as SortOption)}>
              <SelectTrigger className="w-28 h-8 text-xs"><ArrowUpDown className="w-3 h-3 mr-1" /><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="date_desc">Newest</SelectItem>
                <SelectItem value="date_asc">Oldest</SelectItem>
                <SelectItem value="amount_desc">High→Low</SelectItem>
                <SelectItem value="amount_asc">Low→High</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex items-center border rounded-md overflow-hidden">
              <Button variant={viewMode === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-8 rounded-none" onClick={() => setViewMode('list')}><List className="w-3 h-3" /></Button>
              <Button variant={viewMode === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-8 rounded-none" onClick={() => setViewMode('grid')}><LayoutGrid className="w-3 h-3" /></Button>
            </div>
            {isAdmin && <ExportMenu title="Invoices" rows={filtered} columns={exportColumns} />}
            {isAdmin && <Button size="sm" className="h-8 text-xs" onClick={() => navigate('/billing/new')} title="New Invoice" aria-label="New Invoice"><Plus className="w-3 h-3 sm:mr-1" /><span className="hidden sm:inline"> New Invoice</span></Button>}
          </div>
        </div>

        {/* Entity filters row */}
        <div className="flex flex-wrap gap-2 mb-4">
          {pendingReceptionCount > 0 && (
            <Button
              size="sm"
              variant={showAwaitingOnly ? 'default' : 'outline'}
              className="h-7 text-[10px] gap-1"
              onClick={() => setShowAwaitingOnly(v => !v)}
            >
              <Clock className="w-3 h-3" /> Pending Invoices
              <Badge variant="secondary" className="ml-1 text-[9px] h-4 px-1">{pendingReceptionCount}</Badge>
            </Button>
          )}
          {clinics.length > 0 && (
            <SearchableSelect
              value={filterClinic}
              onValueChange={setFilterClinic}
              className="w-32 h-7 text-[10px]"
              placeholder="Clinic"
              searchPlaceholder="Search clinics…"
              options={[{ value: 'all', label: 'All Clinics' }, ...clinics.map(c => ({ value: c, label: c }))]}
            />
          )}
          {labs.length > 0 && (
            <SearchableSelect
              value={filterLab}
              onValueChange={setFilterLab}
              className="w-32 h-7 text-[10px]"
              placeholder="Lab"
              searchPlaceholder="Search labs…"
              options={[{ value: 'all', label: 'All Labs' }, ...labs.map(l => ({ value: l, label: l }))]}
            />
          )}
          {doctors.length > 0 && (
            <SearchableSelect
              value={filterDoctor}
              onValueChange={setFilterDoctor}
              className="w-32 h-7 text-[10px]"
              placeholder="Doctor"
              searchPlaceholder="Search doctors…"
              options={[{ value: 'all', label: 'All Doctors' }, ...doctors.map(d => ({ value: d, label: d }))]}
            />
          )}
          {companies.length > 0 && (
            <SearchableSelect
              value={filterCompany}
              onValueChange={setFilterCompany}
              className="w-32 h-7 text-[10px]"
              placeholder="Company"
              searchPlaceholder="Search companies…"
              options={[{ value: 'all', label: 'All Companies' }, ...companies.map(c => ({ value: c, label: c }))]}
            />
          )}
          {projectNames.length > 1 && (
            <SearchableSelect
              value={filterProject}
              onValueChange={setFilterProject}
              className="w-36 h-7 text-[10px]"
              placeholder="Project"
              searchPlaceholder="Search projects…"
              options={[{ value: 'all', label: 'All Projects' }, ...projectNames.map(p => ({ value: p, label: p }))]}
            />
          )}
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" className="h-7 text-[10px] text-muted-foreground" onClick={clearEntityFilters}>
              Clear filters
            </Button>
          )}
        </div>

        {/* Invoice list */}
        {loading ? <ListSkeleton /> : readError ? (
          <ReadFailure what="invoices" detail={readError} onRetry={() => { setLoading(true); setReloadKey((k) => k + 1); }} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={CreditCard} title="No invoices found" description="Try adjusting your filters or create a new invoice." />

        ) : viewMode === 'list' ? (
          <div className="space-y-2">
            {filtered.map(inv => (
              <Card key={inv.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-3 flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0 cursor-pointer" onClick={() => navigate(`/billing/${inv.id}?view=true`)}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{inv.patient_name}</span>
                      {inv.invoice_number && <span className="text-[10px] font-mono text-muted-foreground">{inv.invoice_number}</span>}
                      <Badge className={`text-[10px] ${statusColor(inv.status)}`}>{inv.status.replace('_', ' ')}</Badge>
                      {(inv.balance_due || 0) < 0 && <Badge className="text-[10px] bg-info/10 text-info">Credit</Badge>}
                      {inv.patient_id && (
                        <div onClick={e => e.stopPropagation()}>
                          <RelationalChip type="patient" id={inv.patient_id} label={inv.patient_name} />
                        </div>
                      )}
                      {inv.case_request_id && (
                        <div onClick={e => e.stopPropagation()}>
                          <RelationalChip type="case" id={inv.case_request_id} label="Source case" />
                        </div>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {formatMoney(inv.amount_usd, (inv as any).currency_local || "USD")} • {formatDate(inv.created_at)}
                      {inv.due_date && ` • Due: ${formatDate(inv.due_date)}`}
                      {inv.balance_due > 0 && <span className="text-destructive"> • Balance: {formatMoney(inv.balance_due, (inv as any).currency_local || "USD")}</span>}
                      {(inv.balance_due || 0) < 0 && <span className="text-info"> • Credit: {formatMoney(Math.abs(inv.balance_due), (inv as any).currency_local || "USD")}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {inv.patient_id && (
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); openPreview('patient', inv.patient_id!); }} title="Quick patient preview">
                        <span className="text-[10px]">👁</span>
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); setLedgerPatient({ name: inv.patient_name, id: inv.patient_id || '' }); }} title="View ledger">
                      <BookOpen className="w-3.5 h-3.5" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="More actions"><MoreVertical className="w-3.5 h-3.5" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={e => e.stopPropagation()}>
                        <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}?view=true`)}><Eye className="w-3 h-3 mr-2" /> View</DropdownMenuItem>
                        {allowEdit && inv.status === 'draft' && <IssueInvoiceMenuItem invoiceId={inv.id} onIssued={() => setReloadKey(key => key + 1)} />}
                        {allowEdit && <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}`)}><Pencil className="w-3 h-3 mr-2" /> Edit</DropdownMenuItem>}
                        {allowPayment && inv.status !== 'paid' && inv.status !== 'cancelled' && (
                          <DropdownMenuItem onClick={() => setPaymentDialogInvoice(inv)}>
                            <ReceiptIcon className="w-3 h-3 mr-2" /> Record Payment
                          </DropdownMenuItem>
                        )}
                        {allowDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => deleteInvoice(inv.id)}>
                              <Trash2 className="w-3 h-3 mr-2" /> Delete
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map(inv => (
              <Card key={inv.id} className="hover:shadow-md transition-shadow cursor-pointer" onClick={() => navigate(`/billing/${inv.id}?view=true`)}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm truncate">{inv.patient_name}</span>
                    <Badge className={`text-[10px] ${statusColor(inv.status)}`}>{inv.status.replace('_', ' ')}</Badge>
                  </div>
                  {inv.invoice_number && <p className="text-[10px] font-mono text-muted-foreground">{inv.invoice_number}</p>}
                  <p className="text-lg font-bold">{formatMoney(inv.amount_usd, (inv as any).currency_local || "USD")}</p>
                  <p className="text-[10px] text-muted-foreground">{formatDate(inv.created_at)}</p>
                  {inv.balance_due > 0 && <p className="text-xs text-destructive">Balance: {formatMoney(inv.balance_due, (inv as any).currency_local || "USD")}</p>}
                  <div className="flex items-center gap-1 pt-1" onClick={e => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setLedgerPatient({ name: inv.patient_name, id: inv.patient_id || '' })} title="Ledger">
                      <BookOpen className="w-3 h-3" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-6 w-6"><MoreVertical className="w-3 h-3" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}?view=true`)}><Eye className="w-3 h-3 mr-2" /> View</DropdownMenuItem>
                        {allowEdit && inv.status === 'draft' && <IssueInvoiceMenuItem invoiceId={inv.id} onIssued={() => setReloadKey(key => key + 1)} />}
                        {allowEdit && <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}`)}><Pencil className="w-3 h-3 mr-2" /> Edit</DropdownMenuItem>}
                        {allowPayment && inv.status !== 'paid' && inv.status !== 'cancelled' && (
                          <DropdownMenuItem onClick={() => setPaymentDialogInvoice(inv)}>
                            <ReceiptIcon className="w-3 h-3 mr-2" /> Record Payment
                          </DropdownMenuItem>
                        )}
                        {allowDelete && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => deleteInvoice(inv.id)}><Trash2 className="w-3 h-3 mr-2" /> Delete</DropdownMenuItem></>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>

      <RecordPaymentDialog
        open={!!paymentDialogInvoice}
        onOpenChange={(v) => { if (!v) setPaymentDialogInvoice(null); }}
        invoice={paymentDialogInvoice}
        onRecorded={() => {
          // re-fetch by toggling reload
          setInvoices(prev => prev); // trigger via setLoading reload
          setLoading(true);
          // simplest: reload via fetch on next effect by changing user dep is not viable; just refetch inline
          (async () => {
            const { data } = await capped<any>(
              supabase.from('invoices').select('id, patient_name, patient_id, amount_usd, amount_base, currency_local, exchange_rate, balance_due, status, created_at, type, display_id, invoice_number, due_date, case_request_id, is_deleted, user_id, secondary_user_ids, client_details, awaiting_reception')
                .eq('is_deleted', false).order('created_at', { ascending: false }),
              200,
              'BillingList.invoices.reload'
            );
            setInvoices((data || []).map((d: any) => ({
              id: d.id, patient_name: d.patient_name, patient_id: d.patient_id,
              amount_usd: d.amount_usd, amount_base: d.amount_base ?? d.amount_usd,
              currency_local: d.currency_local || 'USD', exchange_rate: d.exchange_rate ?? 1,
              balance_due: d.balance_due || 0, status: d.status,
              created_at: d.created_at, type: d.type || 'invoice',
              display_id: d.display_id, invoice_number: d.invoice_number, due_date: d.due_date,
              case_request_id: d.case_request_id,
              awaiting_reception: !!d.awaiting_reception,
            })) as any);
            setLoading(false);
          })();
        }}
      />

      {/* Patient Ledger Sheet */}
      <Sheet open={!!ledgerPatient} onOpenChange={() => setLedgerPatient(null)}>
        <SheetContent className="w-[380px] sm:w-[420px]">
          <SheetHeader>
            <SheetTitle>Account Statement — {ledgerPatient?.name}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-3">
            {ledgerInvoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No invoices for this patient</p>
            ) : (
              <>
                {ledgerInvoices.map(i => (
                  <div key={i.id} className="flex items-center justify-between text-sm border rounded-md p-2 cursor-pointer hover:bg-accent" onClick={() => { setLedgerPatient(null); navigate(`/billing/${i.id}?view=true`); }}>
                    <div>
                      <p className="font-medium text-xs">{i.invoice_number || i.display_id || 'Draft'}</p>
                      <p className="text-[10px] text-muted-foreground">{formatDate(i.created_at)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium text-xs">{formatMoney(i.amount_usd, (i as any).currency_local || "USD")}</p>
                      <Badge className={`text-[9px] ${statusColor(i.status)}`}>{String(i.status ?? '').replace(/_/g, ' ')}</Badge>
                    </div>
                  </div>
                ))}
                <Separator />
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Total Billed</span><span className="font-medium">{formatBase(ledgerInvoices.reduce((s, i) => s + ((i as any).amount_base ?? i.amount_usd), 0))}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Total Paid</span><span className="font-medium text-success">{formatBase(ledgerInvoices.filter(i => i.status === 'paid').reduce((s, i) => s + ((i as any).amount_base ?? i.amount_usd), 0))}</span></div>
                  <div className="flex justify-between font-bold"><span>Outstanding</span><span className="text-destructive">{formatBase(ledgerInvoices.reduce((s, i) => {
                    const r = (i as any).exchange_rate || 1;
                    const bal = i.balance_due || 0;
                    return s + (r === 1 ? bal : bal / r);
                  }, 0))}</span></div>
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Delete Invoice?"
        description="This invoice will be moved to Archives."
        confirmLabel="Delete"
        destructive
        onConfirm={doDeleteInvoice}
      />
      <PageQuickFab id="billing-new-invoice" label="New Invoice" icon={Plus} onClick={() => navigate('/billing/new')} disabled={!isAdmin} />
    </div>
  );
}
