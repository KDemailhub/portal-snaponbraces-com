import { useState, useEffect } from 'react';
import { formatDate } from '@/lib/utils';
import { BASE_CURRENCY, CURRENCY_LIST, formatMoney, formatBase, getPreferredCurrency, resolveFxAtSave, safeNum } from '@/lib/money';
import { getLiveFxRates } from '@/lib/fx-rates.functions';
import { useServerFn } from '@tanstack/react-start';
import { useOrgRole } from '@/hooks/useOrgRole';
import { EmptyState } from '@/components/ui/empty-state';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

import { ListSkeleton } from '@/components/ui/list-skeleton';

import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { capped } from '@/lib/query-cap';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useRole } from '@/hooks/useRole';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import Header from '@/components/Header';
import BillingTabs from '@/components/billing/BillingTabs';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import ReAuthDialog, { requiresReAuth } from '@/components/ReAuthDialog';
import { Plus, Search, Trash2, Receipt, FileText, User } from 'lucide-react';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import RelationalChip from '@/components/RelationalChip';
import { ExportMenu } from '@/components/ExportMenu';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import SavedViewsBar from '@/components/SavedViewsBar';
import { useSavedViews } from '@/hooks/useSavedViews';

interface ExpenseRow {
  id: string;
  vendor_name: string;
  description: string;
  amount: number;          // local-currency amount
  amount_base: number;     // USD snapshot
  currency: string;        // local currency code
  base_currency: string;
  fx_rate: number;
  fx_source: string | null;
  fx_captured_at: string | null;
  category: string;
  is_billable: boolean;
  notes: string | null;
  created_at: string;
  invoice_id: string | null;
  user_id: string | null;
  patient_id: string | null;
  assigned_user_id: string | null;
  visible_to_client: boolean;
}

interface ExpensePreset {
  id: string;
  name: string;
  unit_price: number;
  unit: string | null; // vendor
  discount_type: string | null; // category
  description: string | null;
}

const CATEGORIES = ['general', 'material', 'shipping', 'outsource', 'equipment', 'overhead', 'other'];

export default function ExpensesList() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin } = useRole();
  const { memberships } = useOrgRole();
  const fetchLiveFx = useServerFn(getLiveFxRates);
  const navigate = useNavigate();
  const { openPreview } = useRelationalNav();
  const [searchParams] = useSearchParams();
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);


  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState(searchParams.get('category') || 'all');
  const savedViews = useSavedViews<{ search: string; filterCat: string }>('expenses');
  useEffect(() => { setFilterCat(searchParams.get('category') || 'all'); }, [searchParams]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [expensePresets, setExpensePresets] = useState<ExpensePreset[]>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const expenseTick = usePresetsLive('presets', 'expense_item');

  // Form
  const [vendor, setVendor] = useState('');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('general');
  const [billable, setBillable] = useState(false);
  const [visibleToClient, setVisibleToClient] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  // Multi-line items (JSONB) + currency / FX
  type LineItem = { name: string; qty: number; unit_price: number; preset_id?: string | null };
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [currency, setCurrency] = useState(BASE_CURRENCY);
  const [defaultCurrency, setDefaultCurrency] = useState(BASE_CURRENCY);
  const [baseCurrency] = useState(BASE_CURRENCY);
  const [fxRate, setFxRate] = useState<string>('1');
  const [fxSource, setFxSource] = useState('');

  useEffect(() => {
    let alive = true;
    getPreferredCurrency(memberships.map((m) => m.org_id)).then((preferred) => {
      if (!alive) return;
      setDefaultCurrency(preferred);
      setCurrency(preferred);
      setFxRate(preferred === BASE_CURRENCY ? '1' : '0');
      setFxSource('');
    }).catch(() => {});
    return () => { alive = false; };
  }, [memberships]);

  // Client search
  const [assignedUserId, setAssignedUserId] = useState<string | null>(null);
  const [clientSearch, setClientSearch] = useState('');
  const [clientResults, setClientResults] = useState<{ user_id: string; display_name: string | null; email: string | null }[]>([]);
  const [clientSearchFocused, setClientSearchFocused] = useState(false);
  const [selectedClientName, setSelectedClientName] = useState('');

  // Profile lookup for display
  const [profileMap, setProfileMap] = useState<Record<string, string>>({});
  const [patientMap, setPatientMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!user) return;
    const fetchData = async () => {
      // Load expense presets
      const { data: presetData } = await supabase.from('presets').select('id, name, unit_price, unit, discount_type, description').eq('is_deleted', false).eq('category', 'expense_item');
      setExpensePresets((presetData || []) as unknown as ExpensePreset[]);

      const { data, error: expError } = await capped<any>(
        supabase.from('expenses').select('*').eq('is_deleted', false).order('created_at', { ascending: false }),
        200,
        'ExpensesList.expenses'
      );
      // Money read: a failed read must not render as "No expenses found".
      if (expError) { setReadError(readErrorMessage(expError)); setLoading(false); return; }
      setReadError(null);
      let rows = (data || []) as unknown as ExpenseRow[];


      if (!isAdmin) {
        const scopeUserId = effectiveUserId || user.id;
        // Non-admin: own expenses + visible-to-client expenses assigned to them
        rows = rows.filter(r =>
          r.user_id === scopeUserId ||
          (r.assigned_user_id === scopeUserId && r.visible_to_client)
        );
      }

      const patientIds = [...new Set(rows.map(r => r.patient_id).filter(Boolean))] as string[];
      if (patientIds.length > 0) {
        const { data: patients } = await supabase.from('patients').select('id, patient_name, patient_id_label').in('id', patientIds);
        const map: Record<string, string> = {};
        (patients || []).forEach((p: any) => { map[p.id] = `${p.patient_name}${p.patient_id_label ? ` • ${p.patient_id_label}` : ''}`; });
        setPatientMap(map);
      } else {
        setPatientMap({});
      }

      // Build profile map for assigned users
      const userIds = [...new Set(rows.map(r => r.assigned_user_id).filter(Boolean))] as string[];
      if (userIds.length > 0) {
        const { data: profiles } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', userIds);
        const map: Record<string, string> = {};
        (profiles || []).forEach((p: any) => { map[p.user_id] = p.display_name || p.user_id.slice(0, 8); });
        setProfileMap(map);
      }

      setExpenses(rows);
      setLoading(false);
    };
    fetchData();
  }, [user, effectiveUserId, isAdmin, expenseTick, retryTick]);

  // Client search
  useEffect(() => {
    if (!clientSearchFocused || clientSearch.length < 1) { setClientResults([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('profiles_public').select('user_id, display_name')
        .ilike('display_name', `%${clientSearch}%`).limit(10);
      setClientResults((data || []) as any);
    }, 200);
    return () => clearTimeout(t);
  }, [clientSearch, clientSearchFocused]);

  const filtered = expenses.filter(e => {
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = [
        e.description, e.vendor_name, (e as any).category,
        (e as any).clinic_name, (e as any).lab_name, (e as any).doctor_name, (e as any).company_name,
        (e as any).notes,
      ].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filterCat !== 'all' && e.category !== filterCat) return false;
    return true;
  });

  // Total displayed in base currency (USD), summing the frozen base snapshots.
  const totalAmount = filtered.reduce((s, e) => s + ((e as any).amount_base ?? e.amount), 0);

  const applyPreset = (preset: ExpensePreset) => {
    setDesc(preset.name);
    setVendor(preset.unit || '');
    setAmount(String(preset.unit_price || ''));
    setCategory(preset.discount_type || 'general');
    if (preset.description) setNotes(preset.description);
  };

  const itemsSubtotal = lineItems.reduce((s, li) => s + (Number(li.qty) || 0) * (Number(li.unit_price) || 0), 0);
  const fx = parseFloat(fxRate) || 1;
  const computedAmount = lineItems.length > 0 ? itemsSubtotal : (parseFloat(amount) || 0);
  // FX convention: 1 base = N local, so base = local / fx.
  const baseAmount = currency === baseCurrency || fx === 1 ? computedAmount : computedAmount / fx;

  const addLineItem = () => setLineItems(prev => [...prev, { name: '', qty: 1, unit_price: 0 }]);
  const updateLineItem = (i: number, patch: Partial<LineItem>) =>
    setLineItems(prev => prev.map((li, idx) => idx === i ? { ...li, ...patch } : li));
  const removeLineItem = (i: number) => setLineItems(prev => prev.filter((_, idx) => idx !== i));
  const addPresetAsLine = (preset: ExpensePreset) => {
    setLineItems(prev => [...prev, { name: preset.name, qty: 1, unit_price: preset.unit_price || 0, preset_id: preset.id }]);
  };

  const handleAdd = async () => {
    const finalAmount = computedAmount;
    if (!desc || (!finalAmount && lineItems.length === 0)) { toast.error('Description and amount (or line items) required'); return; }
    setSaving(true);
    let resolvedFx;
    try {
      resolvedFx = await resolveFxAtSave(currency, Number(fxRate), fxSource, fetchLiveFx);
      setFxRate(String(resolvedFx.rate));
      setFxSource(resolvedFx.source);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not resolve the exchange rate');
      setSaving(false);
      return;
    }
    const payload: any = {
      vendor_name: vendor, description: desc,
      // Store the LOCAL-currency amount; DB trigger freezes amount_base = amount / fx_rate (1 base = N local).
      amount: computedAmount,
      currency: currency,
      base_currency: baseCurrency,
      fx_rate: resolvedFx.rate,
      fx_source: resolvedFx.source,
      fx_captured_at: resolvedFx.capturedAt,
      amount_base: currency === baseCurrency ? computedAmount : computedAmount / resolvedFx.rate,
      category, is_billable: billable, notes: notes || null,
      user_id: user!.id,
      assigned_user_id: assignedUserId,
      visible_to_client: visibleToClient,
      items: lineItems.length > 0 ? lineItems : null,
    };
    const { data, error } = await supabase.from('expenses').insert(payload).select().single();
    if (error) { toast.error(error.message); setSaving(false); return; }
    setExpenses(prev => [data as unknown as ExpenseRow, ...prev]);
    if (assignedUserId && selectedClientName) {
      setProfileMap(prev => ({ ...prev, [assignedUserId]: selectedClientName }));
    }
    setDialogOpen(false);
    setVendor(''); setDesc(''); setAmount(''); setNotes(''); setAssignedUserId(null); setSelectedClientName('');
    setVisibleToClient(false); setBillable(false); setLineItems([]); setCurrency(defaultCurrency); setFxRate(defaultCurrency === BASE_CURRENCY ? '1' : '0'); setFxSource('');
    setSaving(false);
    toast.success('Expense added');
    if (user) await logAction({ action: 'Expense Created', target_type: 'expense', target_id: (data as any).id, target_name: desc, user_id: user.id, user_name: user.email || '', details: `Added expense: ${desc}, ${currency} ${safeNum(computedAmount).toFixed(2)} (≈ ${baseCurrency} ${safeNum(baseAmount).toFixed(2)})` });
  };

  const handleDelete = (id: string) => { setDeleteId(id); };
  const doDelete = async () => {
    if (!deleteId) return;
    await supabase.from('expenses').update({ is_deleted: true }).eq('id', deleteId);
    const exp = expenses.find(e => e.id === deleteId);
    if (user) await logAction({ action: 'Expense Deleted', target_type: 'expense', target_id: deleteId, target_name: exp?.description || '', user_id: user.id, user_name: user.email || '', details: `Deleted expense: ${exp?.description}`, severity: 'critical' });
    setExpenses(prev => prev.filter(e => e.id !== deleteId));
    toast.success('Expense deleted');
    setDeleteId(null);
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="Expenses" />
      <BillingTabs />
      <main className="container mx-auto px-4 py-6">
        {/* Summary */}
        <Card className="mb-6">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider">Total Expenses</p>
              <p className="text-2xl font-bold">{formatBase(totalAmount)}</p>
            </div>
            <Badge variant="outline">{filtered.length} records</Badge>
          </CardContent>
        </Card>

        <div className="mb-2">
          <SavedViewsBar
            views={savedViews.views}
            activeView={savedViews.activeView}
            currentFilters={{ search, filterCat }}
            onApply={(v) => { savedViews.setActive(v.id); setSearch(String(v.filters.search ?? '')); setFilterCat(String(v.filters.filterCat ?? 'all')); }}
            onSave={(name) => savedViews.saveView(name, { search, filterCat })}
            onDelete={savedViews.deleteView}
            onClear={() => { savedViews.setActive(null); setSearch(''); setFilterCat('all'); }}
          />
        </div>

        {/* Controls */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search expenses..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Select value={filterCat} onValueChange={setFilterCat}>
            <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
          <ExportMenu title="Expenses" rows={filtered} columns={[
            { key: 'vendor_name', label: 'Vendor' }, { key: 'description', label: 'Description' },
            { key: 'amount', label: 'Amount' }, { key: 'currency', label: 'Currency' },
            { key: 'category', label: 'Category' }, { key: 'created_at', label: 'Date' },
          ]} />
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="h-8 text-xs"><Plus className="w-3 h-3 mr-1" /> Add Expense</Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader><DialogTitle>New Expense</DialogTitle></DialogHeader>
              <div className="space-y-3 max-h-[75vh] overflow-y-auto">
                <div><Label className="text-xs">Vendor</Label><Input value={vendor} onChange={e => setVendor(e.target.value)} placeholder="Vendor name" /></div>
                <div><Label className="text-xs">Description *</Label><Input value={desc} onChange={e => setDesc(e.target.value)} placeholder="What was this expense for?" /></div>

                {/* Line items */}
                <div className="border rounded-md p-2 space-y-2 bg-muted/30">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">Line items {lineItems.length > 0 && <span className="text-muted-foreground font-normal">({lineItems.length})</span>}</Label>
                    <div className="flex items-center gap-1">
                      {expensePresets.length > 0 && (
                        <SearchableSelect
                          value={null}
                          onValueChange={v => { const p = expensePresets.find(x => x.id === v); if (p) addPresetAsLine(p); }}
                          className="h-7 text-[10px] w-32"
                          placeholder="+ Preset"
                          searchPlaceholder="Search presets…"
                          options={expensePresets.map(p => ({ value: p.id, label: p.name }))}
                        />
                      )}
                      <Button type="button" size="sm" variant="outline" className="h-7 text-[10px]" onClick={addLineItem}>
                        <Plus className="w-3 h-3 mr-0.5" /> Add row
                      </Button>
                    </div>
                  </div>
                  {lineItems.length === 0 ? (
                    <p className="text-[10px] text-muted-foreground italic">No line items — using single Amount below. Add line items for itemised tracking.</p>
                  ) : (
                    <div className="space-y-1">
                      {lineItems.map((li, i) => (
                        <div key={i} className="grid grid-cols-12 gap-1 items-center">
                          <Input className="col-span-6 h-7 text-xs" placeholder="Item" value={li.name}
                            onChange={e => updateLineItem(i, { name: e.target.value })} />
                          <Input className="col-span-2 h-7 text-xs" type="number" min={0} placeholder="Qty" value={li.qty}
                            onChange={e => updateLineItem(i, { qty: parseFloat(e.target.value) || 0 })} />
                          <Input className="col-span-3 h-7 text-xs" type="number" min={0} placeholder="Unit price" value={li.unit_price}
                            onChange={e => updateLineItem(i, { unit_price: parseFloat(e.target.value) || 0 })} />
                          <Button type="button" variant="ghost" size="icon" className="col-span-1 h-7 w-7 text-destructive"
                            onClick={() => removeLineItem(i)}>
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      ))}
                      <div className="text-[10px] text-right text-muted-foreground pt-1 border-t">
                        Subtotal: <span className="font-mono font-semibold text-foreground">{formatMoney(safeNum(itemsSubtotal), currency)}</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-1">
                    <Label className="text-xs">Amount {lineItems.length === 0 ? '*' : ''}</Label>
                    <Input type="number" value={lineItems.length > 0 ? safeNum(itemsSubtotal).toFixed(2) : amount}
                      disabled={lineItems.length > 0}
                      onChange={e => setAmount(e.target.value)} placeholder="0" />
                  </div>
                  <div className="col-span-1">
                    <Label className="text-xs">Currency</Label>
                    <SearchableSelect
                      value={currency}
                      onValueChange={(value) => { setCurrency(value); setFxRate(value === BASE_CURRENCY ? '1' : '0'); setFxSource(''); }}
                      options={CURRENCY_LIST.map((item) => ({ value: item.code, label: `${item.symbol} ${item.code} — ${item.name}`, keywords: item.name }))}
                      searchPlaceholder="Search currencies…"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-1">
                    <Label className="text-xs">Category</Label>
                    <Select value={category} onValueChange={setCategory}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>

                {currency !== baseCurrency && (
                  <div className="grid grid-cols-2 gap-2 p-2 rounded border border-warning/30 bg-warning/10">
                    <div>
                      <Label className="text-[10px]">Base currency</Label>
                      <div className="h-8 flex items-center text-xs font-medium">{formatMoney(1, baseCurrency)} · {baseCurrency}</div>
                    </div>
                    <div>
                      <Label className="text-[10px]">Exchange rate (1 {baseCurrency} = ? {currency})</Label>
                      <Input type="number" step="0.0001" className="h-8 text-xs" value={fxRate}
                        onChange={e => { setFxRate(e.target.value); setFxSource('entered manually'); }} />
                    </div>
                    {currency !== defaultCurrency && <p className="col-span-2 text-[10px] text-muted-foreground">Type an exchange rate, or save to use today’s rate</p>}
                    {fxSource && <p className="col-span-2 text-[10px] text-muted-foreground">Source: {fxSource}</p>}
                    {currency === baseCurrency || Number(fxRate) > 0 ? (
                      <div className="col-span-2 text-[10px] text-muted-foreground">
                        Stored as <span className="font-mono font-semibold">{formatMoney(safeNum(baseAmount), baseCurrency)}</span>
                      </div>
                    ) : null}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <Switch checked={billable} onCheckedChange={setBillable} />
                  <Label className="text-xs">Billable to client</Label>
                </div>
                {billable && (
                  <>
                    {/* Client search */}
                    <div className="relative">
                      <Label className="text-xs">Assign to Client</Label>
                      <Input
                        value={selectedClientName || clientSearch}
                        onChange={e => { setClientSearch(e.target.value); setSelectedClientName(''); setAssignedUserId(null); }}
                        onFocus={() => setClientSearchFocused(true)}
                        onBlur={() => setTimeout(() => setClientSearchFocused(false), 200)}
                        placeholder="Search user..."
                      />
                      {clientSearchFocused && clientResults.length > 0 && (
                        <div className="absolute z-10 w-full mt-1 bg-popover border rounded-md shadow-md max-h-36 overflow-y-auto">
                          {clientResults.map(p => (
                            <div key={p.user_id} className="px-3 py-2 text-sm hover:bg-accent cursor-pointer" onClick={() => {
                              setAssignedUserId(p.user_id);
                              setSelectedClientName(p.display_name || p.email || '');
                              setClientSearch('');
                              setClientSearchFocused(false);
                            }}>
                              <span className="font-medium">{p.display_name || p.email}</span>
                              {p.display_name && p.email && <span className="text-xs text-muted-foreground ml-1">{p.email}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch checked={visibleToClient} onCheckedChange={setVisibleToClient} />
                      <Label className="text-xs">Visible to client</Label>
                    </div>
                  </>
                )}
                <div><Label className="text-xs">Notes</Label><Textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} /></div>
                <Button onClick={handleAdd} disabled={saving} className="w-full">{saving ? 'Saving...' : 'Add Expense'}</Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* List */}
        {loading ? <ListSkeleton /> : readError ? (
          <ReadFailure what="expenses" detail={readError} onRetry={() => { setLoading(true); setRetryTick((t) => t + 1); }} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Receipt} title="No expenses found" description="Add an expense to start tracking spend." />

        ) : (
          <div className="space-y-2">
            {filtered.map(exp => (
              <Card key={exp.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-3 flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{exp.description}</span>
                      <Badge variant="outline" className="text-[10px]">{exp.category}</Badge>
                      {exp.is_billable && <Badge className="text-[10px] bg-success/10 text-success">Billable</Badge>}
                      {exp.visible_to_client && <Badge variant="secondary" className="text-[10px]">👁 Client visible</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1 flex-wrap">
                      {exp.vendor_name && <span>{exp.vendor_name} •</span>}
                      <span>{formatDate(exp.created_at)}</span>
                      {exp.currency !== BASE_CURRENCY && exp.fx_rate && <span>• 1 USD = {safeNum(exp.fx_rate).toFixed(6)} {exp.currency}{exp.fx_source ? ` · ${exp.fx_source}` : ''}</span>}
                      {exp.invoice_id && (
                        <RelationalChip
                          type="invoice"
                          id={exp.invoice_id}
                          label="Invoice"
                          className="text-[9px] h-4 px-1"
                        />
                      )}
                      {exp.patient_id && (
                        <RelationalChip
                          type="patient"
                          id={exp.patient_id}
                          label={patientMap[exp.patient_id] || 'Project'}
                          className="text-[9px] h-4 px-1"
                        />
                      )}
                      {exp.assigned_user_id && profileMap[exp.assigned_user_id] && (
                        <span className="text-[10px]">• Client: {profileMap[exp.assigned_user_id]}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-sm">{formatMoney(exp.amount, exp.currency || 'USD')}</span>
                    {isAdmin && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDelete(exp.id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => { if (!o) setDeleteId(null); }}
        title="Delete Expense?"
        description="This expense will be permanently removed."
        confirmLabel="Delete"
        destructive
        onConfirm={doDelete}
      />
    </div>
  );
}
