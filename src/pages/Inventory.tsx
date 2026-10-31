import { useEffect, useState, useMemo } from 'react';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { useSearchParams, useNavigate } from '@/lib/router-compat';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { sendNotification } from '@/lib/notifications';
import { useModuleAccess } from '@/hooks/useModuleAccess';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { capped } from '@/lib/query-cap';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import { format } from 'date-fns';
import { Package, Plus, AlertTriangle, ArrowDownCircle, ArrowUpCircle, RefreshCw, Search, LayoutGrid, List } from 'lucide-react';
import { ExportMenu } from '@/components/ExportMenu';
import { EmptyState } from '@/components/ui/empty-state';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

import PageHeader from '@/components/layout/PageHeader';
import PageQuickFab from '@/components/PageQuickFab';
import InventoryImportDialog from '@/components/inventory/InventoryImportDialog';
import StockTakePanel from '@/components/inventory/StockTakePanel';
import PurchaseRequestsPanel from '@/components/inventory/PurchaseRequestsPanel';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';
import { LoadMoreBar } from '@/components/ui/load-more';


interface InventoryItem {
  id: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  min_stock: number;
  cost_per_unit: number;
  supplier: string | null;
  notes: string | null;
  is_deleted: boolean;
  created_at: string;
  org_id: string | null;
}

const CENTRAL = 'central';

interface InventoryTransaction {
  id: string;
  item_id: string;
  job_id: string | null;
  qty: number;
  transaction_type: string;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  item_name?: string;
  procedure_record_id?: string | null;
  procedure_records?: { performed_by_entity_id: string | null; settings_entities: { name: string } | null } | null;
}

const CATEGORIES = ['material', 'consumable', 'tool', 'packaging', 'other'];
/** Movement types that reduce stock. Count corrections can go either way. */
const NEGATIVE_TX = new Set(['use', 'consume', 'count_loss', 'waste']);

export default function Inventory() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { isAdmin, isProduction, isCoordinator } = useRole();
  const { can } = usePermissions();
  const { access } = useModuleAccess();
  // Layered: explicit permission grant > role default > legacy module access.
  const canEdit = can('production', 'edit', 'inventory') || can('inventory', 'edit') || isAdmin || access === 'full';
  const canTransact = canEdit || can('inventory', 'create') || isProduction || isCoordinator || access === 'domain';
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [txLimit, setTxLimit] = useState(100);
  const [doctorFilter, setDoctorFilter] = useState('all');
  // Stockroom: central lab (org_id NULL) or one clinic organisation. The database
  // (can_use_inventory) decides which rows each person can read; this only picks one.
  const [allItems, setAllItems] = useState<InventoryItem[]>([]);
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [stockroom, setStockroom] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState({ name: '', category: 'material', unit: 'pcs', current_stock: 0, min_stock: 0, cost_per_unit: 0, supplier: '', notes: '' });
  const [txForm, setTxForm] = useState({ item_id: '', qty: 0, transaction_type: 'restock', notes: '' });

  // Search, sort, view mode
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<string>(searchParams.get('sort') || 'name');
  const [filterCat, setFilterCat] = useState<string>(searchParams.get('category') || 'all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  useEffect(() => {
    setSortBy(searchParams.get('sort') || 'name');
    setFilterCat(searchParams.get('category') || 'all');
  }, [searchParams]);

  const fetchData = async () => {
    const [itemsRes, txRes] = await Promise.all([
      capped<any>(
        supabase.from('inventory_items').select('*').eq('is_deleted', false).order('name'),
        200,
        'Inventory.items'
      ),
      supabase.from('inventory_transactions').select('*').order('created_at', { ascending: false }).limit(txLimit),
    ]);
    // Stock levels drive reordering — a failed read must not show zero items.
    if (itemsRes.error || txRes.error) { setReadError(readErrorMessage(itemsRes.error ?? txRes.error)); setLoading(false); return; }
    setReadError(null);
    const itemsData = itemsRes.data;
    const txData = txRes.data;
    setAllItems((itemsData as any) || []);
    // Doctor attribution: resolve procedure performers by id (no FK embed exists).
    const procIds = Array.from(new Set((txData || []).map((t: any) => t.procedure_record_id).filter(Boolean)));
    const procMap = new Map<string, any>();
    if (procIds.length) {
      // soft-delete-ok: history must still name the performer of an archived procedure
      const { data: procs } = await supabase.from('procedure_records').select('id, performed_by_entity_id').in('id', procIds as string[]).limit(1000);
      const entIds = Array.from(new Set((procs || []).map((p: any) => p.performed_by_entity_id).filter(Boolean)));
      const { data: ents } = entIds.length
        // soft-delete-ok: archived doctors keep their name on past stock movements
        ? await supabase.from('settings_entities').select('id, entity_name').in('id', entIds as string[]).limit(1000)
        : { data: [] as any[] };
      const entName = new Map((ents || []).map((e: any) => [e.id, e.entity_name]));
      (procs || []).forEach((p: any) => procMap.set(p.id, {
        performed_by_entity_id: p.performed_by_entity_id,
        settings_entities: p.performed_by_entity_id ? { name: entName.get(p.performed_by_entity_id) ?? null } : null,
      }));
    }
    const txWithNames = (txData || []).filter((tx: any) => (itemsData as any)?.some((i: any) => i.id === tx.item_id)).map((tx: any) => ({
      ...tx,
      procedure_records: tx.procedure_record_id ? procMap.get(tx.procedure_record_id) ?? null : null,
      item_name: (itemsData as any)?.find((i: any) => i.id === tx.item_id)?.name || 'Unknown',
    }));
    setTransactions(txWithNames);
    setLoading(false);
  };


  useEffect(() => {
    void (async () => {
      const mine = await supabase.rpc('my_org_ids' as never);
      const ids = ((mine.data as unknown as string[]) ?? []);
      const q = supabase.from('organisations').select('id,name').is('archived_at', null).order('name');
      const { data } = isAdmin ? await q : ids.length ? await q.in('id', ids) : { data: [] };
      setOrgs((data as any) ?? []);
    })();
  }, [isAdmin]);

  const stockrooms = useMemo(() => {
    const list: { id: string; name: string }[] = [];
    const internal = isAdmin || allItems.some((i) => i.org_id === null) || (!orgs.length && (isProduction || isCoordinator));
    if (internal) list.push({ id: CENTRAL, name: 'Central lab' });
    for (const o of orgs) list.push(o);
    for (const i of allItems) if (i.org_id && !list.some((l) => l.id === i.org_id)) list.push({ id: i.org_id, name: 'Clinic stockroom' });
    return list;
  }, [orgs, allItems, isAdmin, isProduction, isCoordinator]);

  useEffect(() => {
    if (!stockroom && stockrooms.length) setStockroom(stockrooms[0].id);
  }, [stockrooms, stockroom]);

  useEffect(() => {
    const org = stockroom === CENTRAL ? null : stockroom;
    setItems(allItems.filter((i) => (i.org_id ?? null) === org));
  }, [allItems, stockroom]);
  const isClinicRoom = !!stockroom && stockroom !== CENTRAL;
  const visibleTransactions = useMemo(() => {
    const ids = new Set(items.map((item) => item.id));
    return transactions.filter((tx) => ids.has(tx.item_id));
  }, [items, transactions]);

  const doctorOptions = useMemo(() => {
    const doctors = new Map<string, string>();
    for (const tx of visibleTransactions) {
      const procedure = tx.procedure_records;
      if (procedure?.performed_by_entity_id) doctors.set(procedure.performed_by_entity_id, procedure.settings_entities?.name ?? 'Doctor record');
    }
    return Array.from(doctors, ([value, label]) => ({ value, label }));
  }, [visibleTransactions]);
  const doctorTransactions = visibleTransactions.filter(tx => doctorFilter === 'all' || (doctorFilter === 'unattributed' ? !tx.procedure_records?.performed_by_entity_id : tx.procedure_records?.performed_by_entity_id === doctorFilter));

  const invTick = usePresetsLive('inventory_items');
  useEffect(() => { fetchData(); }, [invTick, txLimit]);

  const filteredItems = useMemo(() => {
    let result = items.filter(i => {
      if (search && ![i.name, i.supplier, i.category, i.notes, i.unit].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase())) return false;
      if (filterCat !== 'all' && i.category !== filterCat) return false;
      return true;
    });
    result.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'stock') return a.current_stock - b.current_stock;
      if (sortBy === 'cost') return (b.cost_per_unit * b.current_stock) - (a.cost_per_unit * a.current_stock);
      if (sortBy === 'category') return a.category.localeCompare(b.category);
      return 0;
    });
    return result;
  }, [items, search, sortBy, filterCat]);

  const stockValue = useMemo(() => items.reduce((s, i) => s + (i.current_stock * i.cost_per_unit), 0), [items]);

  // Variance view: recipe/manual consumption vs restock vs count corrections.
  const movementTotals = useMemo(() => {
    const t = { use: 0, restock: 0, count_gain: 0, count_loss: 0 } as Record<string, number>;
    for (const tx of visibleTransactions) {
      const key = tx.transaction_type === 'consume' ? 'use' : tx.transaction_type;
      if (key in t) t[key] += Number(tx.qty || 0);
    }
    return t as { use: number; restock: number; count_gain: number; count_loss: number };
  }, [visibleTransactions]);

  const openAdd = () => {
    setEditItem(null);
    setForm({ name: '', category: 'material', unit: 'pcs', current_stock: 0, min_stock: 0, cost_per_unit: 0, supplier: '', notes: '' });
    setDialogOpen(true);
  };

  const openEdit = (item: InventoryItem | null) => {
    if (!canEdit) return;
    setEditItem(item);
    if (item) {
      setForm({ name: item.name, category: item.category, unit: item.unit, current_stock: item.current_stock, min_stock: item.min_stock, cost_per_unit: item.cost_per_unit, supplier: item.supplier || '', notes: item.notes || '' });
    } else {
      setForm({ name: '', category: 'material', unit: 'pcs', current_stock: 0, min_stock: 0, cost_per_unit: 0, supplier: '', notes: '' });
    }
    setDialogOpen(true);
  };

  // Stock movements are a MONEY/STOCK surface: the synchronous ref guard here
  // pairs with the 30s database duplicate window on inventory_transactions.
  const itemGuard = useSubmitGuard();
  const txGuard = useSubmitGuard();

  const saveItem = async () => {
    const payload = { name: form.name, category: form.category, unit: form.unit, current_stock: form.current_stock, min_stock: form.min_stock, cost_per_unit: form.cost_per_unit, supplier: form.supplier || null, notes: form.notes || null };
    if (editItem) {
      const { error } = await supabase.from('inventory_items').update(payload).eq('id', editItem.id);
      if (error) { toast.error('Failed to update'); return; }
      if (user) await logAction({ action: 'Inventory Item Updated', target_type: 'inventory_item', target_id: editItem.id, target_name: form.name, user_id: user.id, user_name: user.email || '', details: `Updated inventory item: ${form.name}` });
      toast.success('Item updated');
    } else {
      // Confirm the row came back — a refused insert returns no row, and the
      // form used to close as if the item had been created.
      const { data: created, error } = await supabase.from('inventory_items').insert({ ...payload, org_id: isClinicRoom ? stockroom : null }).select('id').single();
      if (error || !created) {
        toast.error(error?.message ? `Could not create the item — ${error.message}` : 'Could not create the item — you may not have permission to manage stock.');
        return;
      }
      if (user) await logAction({ action: 'Inventory Item Created', target_type: 'inventory_item', target_id: created.id, target_name: form.name, user_id: user.id, user_name: user.email || '', details: `Created inventory item: ${form.name}` });
      toast.success('Item created');
    }
    setDialogOpen(false);
    fetchData();
  };

  const openTransaction = (type: string) => {
    setTxForm({ item_id: items[0]?.id || '', qty: 0, transaction_type: type, notes: '' });
    setTxDialogOpen(true);
  };

  const saveTransaction = async () => {
    if (!txForm.item_id || txForm.qty <= 0) { toast.error('Select item and valid quantity'); return; }
    const { data: tx, error } = await supabase.from('inventory_transactions').insert({
      item_id: txForm.item_id,
      qty: txForm.qty,
      transaction_type: txForm.transaction_type,
      notes: txForm.notes || null,
      created_by: user?.id,
    }).select('id').single();
    // No row back means the movement was refused; never adjust the stock figure
    // afterwards, or the count drifts away from its own history.
    if (error || !tx) {
      toast.error(error?.message ? `Could not record the stock movement — ${error.message}` : 'Could not record the stock movement — you may not have permission to manage stock.');
      return;
    }

    const item = items.find(i => i.id === txForm.item_id);
    if (item) {
      const delta = txForm.transaction_type === 'use' ? -txForm.qty : txForm.qty;
      await supabase.from('inventory_items').update({ current_stock: item.current_stock + delta }).eq('id', item.id);
      if (user) await logAction({ action: `Inventory ${txForm.transaction_type === 'use' ? 'Usage' : 'Restock'}`, target_type: 'inventory_transaction', target_id: item.id, target_name: item.name, user_id: user.id, user_name: user.email || '', details: `${txForm.transaction_type}: ${txForm.qty} ${item.unit}`, old_value: item.current_stock, new_value: item.current_stock + delta });
      // When consuming for a job, link inventory item ⇄ production_job so Patient → Lots/Materials widget renders it.
      if (txForm.transaction_type === 'use' && (txForm as any).job_id) {
        await supabase.from('entity_links').insert({
          from_kind: 'inventory_item',
          from_id: item.id,
          to_kind: 'production_job',
          to_id: (txForm as any).job_id,
          rel_type: 'consumed_by',
          metadata: { qty: txForm.qty, unit: item.unit } as never,
          created_by: user?.id,
        } as never);
      }
      const newStock = item.current_stock + delta;
      if (newStock <= item.min_stock && item.current_stock > item.min_stock) {
        await sendNotification({
          eventType: 'low_stock_alert',
          placeholders: {
            item_name: item.name,
            current_stock: String(newStock),
            min_stock: String(item.min_stock),
          },
        });
      }
    }
    toast.success('Transaction recorded');
    setTxDialogOpen(false);
    fetchData();
  };

  const exportColumns = [
    { key: 'name' as const, label: 'Name' },
    { key: 'category' as const, label: 'Category' },
    { key: 'unit' as const, label: 'Unit' },
    { key: 'current_stock' as const, label: 'Stock' },
    { key: 'min_stock' as const, label: 'Min Stock' },
    { key: 'cost_per_unit' as const, label: 'Cost/Unit' },
    { key: 'supplier' as const, label: 'Supplier' },
  ];

  const lowStockItems = items.filter(i => i.current_stock <= i.min_stock);

  if (loading) return <div className="p-6 flex items-center justify-center min-h-[50vh]"><div className="animate-pulse text-muted-foreground">Loading inventory...</div></div>;

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      <PageHeader
        breadcrumbs={[{ label: 'Home', to: '/home' }, { label: 'Operations' }, { label: 'Inventory' }]}
        title="Inventory"
        description="Material and supply management"
        actions={
          <>
            {canTransact && (
              <>
                <Button variant="outline" size="sm" onClick={() => openTransaction('use')} title="Use" aria-label="Use"><ArrowDownCircle className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Use</span></Button>
                <Button variant="outline" size="sm" onClick={() => openTransaction('restock')} title="Restock" aria-label="Restock"><ArrowUpCircle className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Restock</span></Button>
              </>
            )}
            {canEdit && <Button size="sm" onClick={openAdd} title="Add Item" aria-label="Add Item"><Plus className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Add Item</span></Button>}
            {canEdit && !isClinicRoom && <InventoryImportDialog onImported={fetchData} />}
            <ExportMenu title="Inventory" rows={filteredItems} columns={exportColumns} />
          </>
        }
      />

      {stockrooms.length > 0 && (
        <div className="flex items-center gap-2">
          <Label className="text-xs text-muted-foreground">Stockroom</Label>
          <Select value={stockroom} onValueChange={setStockroom}>
            <SelectTrigger className="w-64 h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>{stockrooms.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}

      {/* Stock Value + Low Stock */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10"><Package className="h-5 w-5 text-primary" /></div>
            <div>
              <p className="text-2xl font-bold">${stockValue.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">Total Stock Value</p>
            </div>
          </CardContent>
        </Card>
        {lowStockItems.length > 0 && (
          <Card className="border-destructive/50">
            <CardContent className="p-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:flex">
              <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-destructive">Low Stock Alert ({lowStockItems.length})</p>
                <p className="text-xs text-muted-foreground whitespace-normal [overflow-wrap:anywhere]">{lowStockItems.map(i => i.name).join(', ')}</p>
              </div>
              {isClinicRoom && (
                <Button size="sm" variant="outline" className="col-span-2 ml-auto shrink-0" onClick={() => navigate(`/shop?q=${encodeURIComponent(lowStockItems[0]?.name ?? '')}`)}>
                  Order from Shop
                </Button>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      <Tabs defaultValue={searchParams.get('tab') || 'catalog'}>
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="catalog">Catalog ({items.length})</TabsTrigger>
          <TabsTrigger value="transactions">Transactions</TabsTrigger>
          <TabsTrigger value="stocktake">Stock takes</TabsTrigger>
          <TabsTrigger value="purchases">Purchases</TabsTrigger>
        </TabsList>

        <TabsContent value="catalog">
          {/* Search, Sort, Filter, View Toggle */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 mb-4">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input placeholder="Search items..." className="pl-9 h-9" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Select value={filterCat} onValueChange={setFilterCat}>
              <SelectTrigger className="w-32 h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {CATEGORIES.map(c => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={setSortBy}>
              <SelectTrigger className="w-28 h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="name">Name</SelectItem>
                <SelectItem value="stock">Stock</SelectItem>
                <SelectItem value="cost">Value</SelectItem>
                <SelectItem value="category">Category</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex border rounded-md overflow-hidden">
              <Button variant={viewMode === 'grid' ? 'secondary' : 'ghost'} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode('grid')}>
                <LayoutGrid className="h-4 w-4" />
              </Button>
              <Button variant={viewMode === 'list' ? 'secondary' : 'ghost'} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode('list')}>
                <List className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredItems.map(item => (
                <Card key={item.id} className={`cursor-pointer hover:shadow-md transition-shadow ${canEdit ? '' : 'cursor-default'}`} onClick={() => openEdit(item)}>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm">{item.name}</span>
                      <Badge variant="outline" className="text-[10px]">{item.category}</Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className={`text-2xl font-bold ${item.current_stock <= item.min_stock ? 'text-destructive' : ''}`}>
                        {item.current_stock}
                      </span>
                      <span className="text-xs text-muted-foreground">{item.unit}</span>
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Min: {item.min_stock}</span>
                      <span>${item.cost_per_unit}/{item.unit}</span>
                    </div>
                    {item.supplier && <p className="text-xs text-muted-foreground truncate">Supplier: {item.supplier}</p>}
                  </CardContent>
                </Card>
              ))}
              {readError ? (
                <div className="col-span-full">
                  <ReadFailure what="inventory" detail={readError} onRetry={() => { setLoading(true); fetchData(); }} />
                </div>
              ) : filteredItems.length === 0 && (

                <div className="col-span-full">
                  <EmptyState
                    icon={Package}
                    title="No items found"
                    description={search ? 'Try a different search term or clear the filter.' : 'Add your first inventory item to start tracking stock.'}
                    action={canEdit && !search ? <Button size="sm" onClick={() => openEdit(null)}><Plus className="h-3.5 w-3.5 mr-1" />Add item</Button> : undefined}
                  />
                </div>
              )}
            </div>
          ) : (
            <Card>
              <CardContent className="p-0">
                <div className="divide-y">
                  {filteredItems.map(item => (
                    <div key={item.id} className={`flex items-center gap-3 p-3 hover:bg-muted/50 transition-colors ${canEdit ? 'cursor-pointer' : ''}`} onClick={() => openEdit(item)}>
                      <Package className="h-4 w-4 text-muted-foreground shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{item.name}</span>
                          <Badge variant="outline" className="text-[10px]">{item.category}</Badge>
                        </div>
                        {item.supplier && <p className="text-xs text-muted-foreground">Supplier: {item.supplier}</p>}
                      </div>
                      <div className="text-right shrink-0">
                        <span className={`text-sm font-bold ${item.current_stock <= item.min_stock ? 'text-destructive' : ''}`}>{item.current_stock} {item.unit}</span>
                        <p className="text-[10px] text-muted-foreground">${(item.current_stock * item.cost_per_unit).toLocaleString()}</p>
                      </div>
                    </div>
                  ))}
                  {readError ? (
                    <div className="p-4">
                      <ReadFailure what="inventory" detail={readError} onRetry={() => { setLoading(true); fetchData(); }} />
                    </div>
                  ) : filteredItems.length === 0 && (

                    <div className="p-4">
                      <EmptyState icon={Package} title="No items found" description={search ? 'Try a different search term.' : 'Add your first inventory item.'} />
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="transactions">
          <div className="mb-3 max-w-sm">
            <SearchableSelect value={doctorFilter} onValueChange={setDoctorFilter} searchPlaceholder="Search doctors…" options={[{ value: 'all', label: 'All doctors and movements' }, { value: 'unattributed', label: 'No procedure doctor / other movements' }, ...doctorOptions]} />
          </div>
          <Card>
            <CardContent className="p-0">
              <div className="divide-y">
                {doctorTransactions.map(tx => (
                  <div key={tx.id} className="flex items-center gap-3 p-4">
                    {NEGATIVE_TX.has(tx.transaction_type) ? <ArrowDownCircle className="h-4 w-4 text-destructive" /> : tx.transaction_type === 'restock' ? <ArrowUpCircle className="h-4 w-4 text-success" /> : tx.transaction_type === 'count_gain' ? <RefreshCw className="h-4 w-4 text-success" /> : <RefreshCw className="h-4 w-4 text-muted-foreground" />}
                    <div className="flex-1">
                      <p className="text-sm font-medium">{tx.item_name}</p>
                      <p className="text-xs text-muted-foreground">{tx.notes || tx.transaction_type}</p>
                      {tx.procedure_record_id && <p className="text-xs text-muted-foreground">Performed by: {tx.procedure_records?.settings_entities?.name ?? 'Unavailable / not attributed'}</p>}
                    </div>
                    <span className={`text-sm font-mono font-medium ${NEGATIVE_TX.has(tx.transaction_type) ? 'text-destructive' : 'text-success'}`}>
                      {NEGATIVE_TX.has(tx.transaction_type) ? '-' : '+'}{tx.qty}
                    </span>
                    <span className="text-xs text-muted-foreground">{format(new Date(tx.created_at), 'dd/MM HH:mm')}</span>
                  </div>
                ))}
                {visibleTransactions.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">No transactions yet.</p>}
                <LoadMoreBar loaded={transactions.length} limit={txLimit} onMore={() => setTxLimit(l => l + 100)} label="stock movements" loading={loading} />

              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="stocktake" className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Used (jobs & chair-side)', value: movementTotals.use, tone: 'text-destructive' },
              { label: 'Restocked', value: movementTotals.restock, tone: 'text-success' },
              { label: 'Count corrections up', value: movementTotals.count_gain, tone: 'text-success' },
              { label: 'Count corrections down', value: movementTotals.count_loss, tone: 'text-destructive' },
            ].map(m => (
              <Card key={m.label}>
                <CardContent className="p-3">
                  <p className={`text-xl font-bold ${m.tone}`}>{m.value}</p>
                  <p className="text-[11px] text-muted-foreground">{m.label}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <StockTakePanel items={items as any} canManage={canTransact} onApplied={fetchData} />
        </TabsContent>

        <TabsContent value="purchases" className="space-y-4">
          <PurchaseRequestsPanel items={items} onReceived={fetchData} />
        </TabsContent>
      </Tabs>

      {/* Add/Edit Item Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden">
          <DialogHeader><DialogTitle>{editItem ? 'Edit Item' : 'Add Inventory Item'}</DialogTitle></DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            <div><Label>Name</Label><Input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Category</Label>
                <Select value={form.category} onValueChange={v => setForm(p => ({ ...p, category: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Unit</Label><Input value={form.unit} onChange={e => setForm(p => ({ ...p, unit: e.target.value }))} /></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Current Stock</Label><Input type="number" value={form.current_stock} onChange={e => setForm(p => ({ ...p, current_stock: parseFloat(e.target.value) || 0 }))} /></div>
              <div><Label>Min Stock</Label><Input type="number" value={form.min_stock} onChange={e => setForm(p => ({ ...p, min_stock: parseFloat(e.target.value) || 0 }))} /></div>
              <div><Label>Cost/Unit</Label><Input type="number" value={form.cost_per_unit} onChange={e => setForm(p => ({ ...p, cost_per_unit: parseFloat(e.target.value) || 0 }))} /></div>
            </div>
            <div><Label>Supplier</Label><Input value={form.supplier} onChange={e => setForm(p => ({ ...p, supplier: e.target.value }))} /></div>
          </div>
          <DialogFooter className="shrink-0 border-t pt-3">
            <SubmitButton busy={itemGuard.busy} stage={itemGuard.stage} onClick={() => itemGuard.run(saveItem)}>
              {editItem ? 'Update Item' : 'Create Item'}
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transaction Dialog */}
      <Dialog open={txDialogOpen} onOpenChange={setTxDialogOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden">
          <DialogHeader><DialogTitle>{txForm.transaction_type === 'use' ? 'Record Usage' : 'Restock'}</DialogTitle></DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            <div>
              <Label>Item</Label>
              <SearchableSelect
                value={txForm.item_id}
                onValueChange={v => setTxForm(p => ({ ...p, item_id: v }))}
                options={items.map(i => ({ value: i.id, label: i.name, hint: `${i.current_stock} ${i.unit}`, group: i.category, keywords: i.supplier || undefined }))}
                placeholder="Select item"
                searchPlaceholder="Search items…"
              />
            </div>
            <div><Label>Quantity</Label><Input type="number" min={1} value={txForm.qty} onChange={e => setTxForm(p => ({ ...p, qty: parseFloat(e.target.value) || 0 }))} /></div>
            <div><Label>Notes</Label><Input value={txForm.notes} onChange={e => setTxForm(p => ({ ...p, notes: e.target.value }))} placeholder="Optional notes" /></div>
          </div>
          <DialogFooter className="shrink-0 border-t pt-3">
            <SubmitButton busy={txGuard.busy} stage={txGuard.stage} onClick={() => txGuard.run(saveTransaction)}>
              {txForm.transaction_type === 'use' ? 'Record Usage' : 'Record Restock'}
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PageQuickFab id="inventory-add-item" label="Add Item" icon={Plus} onClick={openAdd} disabled={!canEdit} />
    </div>
  );
}
