import { useEffect, useState } from 'react';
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
import { useRole } from '@/hooks/useRole';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import { format } from 'date-fns';
import { Package, Plus, AlertTriangle, ArrowDownCircle, ArrowUpCircle, RefreshCw } from 'lucide-react';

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
}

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
}

const CATEGORIES = ['material', 'consumable', 'tool', 'packaging', 'other'];

export default function Inventory() {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { access } = useModuleAccess();
  const canEdit = isAdmin || access === 'full';
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState({ name: '', category: 'material', unit: 'pcs', current_stock: 0, min_stock: 0, cost_per_unit: 0, supplier: '', notes: '' });
  const [txForm, setTxForm] = useState({ item_id: '', qty: 0, transaction_type: 'restock', notes: '' });

  const fetchData = async () => {
    const [{ data: itemsData }, { data: txData }] = await Promise.all([
      supabase.from('inventory_items').select('*').eq('is_deleted', false).order('name'),
      supabase.from('inventory_transactions').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    setItems((itemsData as any) || []);
    const txWithNames = (txData || []).map((tx: any) => ({
      ...tx,
      item_name: (itemsData as any)?.find((i: any) => i.id === tx.item_id)?.name || 'Unknown',
    }));
    setTransactions(txWithNames);
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);

  const openAdd = () => {
    setEditItem(null);
    setForm({ name: '', category: 'material', unit: 'pcs', current_stock: 0, min_stock: 0, cost_per_unit: 0, supplier: '', notes: '' });
    setDialogOpen(true);
  };

  const openEdit = (item: InventoryItem) => {
    setEditItem(item);
    setForm({ name: item.name, category: item.category, unit: item.unit, current_stock: item.current_stock, min_stock: item.min_stock, cost_per_unit: item.cost_per_unit, supplier: item.supplier || '', notes: item.notes || '' });
    setDialogOpen(true);
  };

  const saveItem = async () => {
    const payload = { name: form.name, category: form.category, unit: form.unit, current_stock: form.current_stock, min_stock: form.min_stock, cost_per_unit: form.cost_per_unit, supplier: form.supplier || null, notes: form.notes || null };
    if (editItem) {
      const { error } = await supabase.from('inventory_items').update(payload).eq('id', editItem.id);
      if (error) { toast.error('Failed to update'); return; }
      if (user) await logAction({ action: 'Inventory Item Updated', target_type: 'inventory_item', target_id: editItem.id, target_name: form.name, user_id: user.id, user_name: user.email || '', details: `Updated inventory item: ${form.name}` });
      toast.success('Item updated');
    } else {
      const { error } = await supabase.from('inventory_items').insert(payload);
      if (error) { toast.error('Failed to create: ' + error.message); return; }
      if (user) await logAction({ action: 'Inventory Item Created', target_type: 'inventory_item', target_id: '', target_name: form.name, user_id: user.id, user_name: user.email || '', details: `Created inventory item: ${form.name}` });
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
    const { error } = await supabase.from('inventory_transactions').insert({
      item_id: txForm.item_id,
      qty: txForm.qty,
      transaction_type: txForm.transaction_type,
      notes: txForm.notes || null,
      created_by: user?.id,
    });
    if (error) { toast.error('Failed: ' + error.message); return; }

    // Update stock
    const item = items.find(i => i.id === txForm.item_id);
    if (item) {
      const delta = txForm.transaction_type === 'use' ? -txForm.qty : txForm.qty;
      await supabase.from('inventory_items').update({ current_stock: item.current_stock + delta }).eq('id', item.id);
      if (user) await logAction({ action: `Inventory ${txForm.transaction_type === 'use' ? 'Usage' : 'Restock'}`, target_type: 'inventory_transaction', target_id: item.id, target_name: item.name, user_id: user.id, user_name: user.email || '', details: `${txForm.transaction_type}: ${txForm.qty} ${item.unit}`, old_value: item.current_stock, new_value: item.current_stock + delta });
      // Low stock alert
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

  const lowStockItems = items.filter(i => i.current_stock <= i.min_stock);

  if (loading) return <div className="p-6 flex items-center justify-center min-h-[50vh]"><div className="animate-pulse text-muted-foreground">Loading inventory...</div></div>;

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Inventory</h1>
          <p className="text-sm text-muted-foreground">Material and supply management</p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => openTransaction('use')}><ArrowDownCircle className="h-4 w-4 mr-2" /> Use</Button>
            <Button variant="outline" onClick={() => openTransaction('restock')}><ArrowUpCircle className="h-4 w-4 mr-2" /> Restock</Button>
            <Button onClick={openAdd}><Plus className="h-4 w-4 mr-2" /> Add Item</Button>
          </div>
        )}
      </div>

      {lowStockItems.length > 0 && (
        <Card className="border-destructive/50">
          <CardContent className="p-4 flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            <div>
              <p className="text-sm font-medium text-destructive">Low Stock Alert</p>
              <p className="text-xs text-muted-foreground">{lowStockItems.map(i => i.name).join(', ')}</p>
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="catalog">
        <TabsList>
          <TabsTrigger value="catalog">Catalog ({items.length})</TabsTrigger>
          <TabsTrigger value="transactions">Transactions</TabsTrigger>
        </TabsList>

        <TabsContent value="catalog">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map(item => (
              <Card key={item.id} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => isAdmin && openEdit(item)}>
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
                    <span>₹{item.cost_per_unit}/{item.unit}</span>
                  </div>
                  {item.supplier && <p className="text-xs text-muted-foreground truncate">Supplier: {item.supplier}</p>}
                </CardContent>
              </Card>
            ))}
            {items.length === 0 && <p className="text-sm text-muted-foreground col-span-3 text-center py-8">No inventory items yet.</p>}
          </div>
        </TabsContent>

        <TabsContent value="transactions">
          <Card>
            <CardContent className="p-0">
              <div className="divide-y">
                {transactions.map(tx => (
                  <div key={tx.id} className="flex items-center gap-3 p-4">
                    {tx.transaction_type === 'use' ? <ArrowDownCircle className="h-4 w-4 text-destructive" /> : tx.transaction_type === 'restock' ? <ArrowUpCircle className="h-4 w-4 text-green-600" /> : <RefreshCw className="h-4 w-4 text-muted-foreground" />}
                    <div className="flex-1">
                      <p className="text-sm font-medium">{tx.item_name}</p>
                      <p className="text-xs text-muted-foreground">{tx.notes || tx.transaction_type}</p>
                    </div>
                    <span className={`text-sm font-mono font-medium ${tx.transaction_type === 'use' ? 'text-destructive' : 'text-green-600'}`}>
                      {tx.transaction_type === 'use' ? '-' : '+'}{tx.qty}
                    </span>
                    <span className="text-xs text-muted-foreground">{format(new Date(tx.created_at), 'dd/MM HH:mm')}</span>
                  </div>
                ))}
                {transactions.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">No transactions yet.</p>}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Add/Edit Item Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editItem ? 'Edit Item' : 'Add Inventory Item'}</DialogTitle></DialogHeader>
          <div className="space-y-3">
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
          <DialogFooter><Button onClick={saveItem}>{editItem ? 'Update' : 'Create'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transaction Dialog */}
      <Dialog open={txDialogOpen} onOpenChange={setTxDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{txForm.transaction_type === 'use' ? 'Record Usage' : 'Restock'}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Item</Label>
              <Select value={txForm.item_id} onValueChange={v => setTxForm(p => ({ ...p, item_id: v }))}>
                <SelectTrigger><SelectValue placeholder="Select item" /></SelectTrigger>
                <SelectContent>{items.map(i => <SelectItem key={i.id} value={i.id}>{i.name} ({i.current_stock} {i.unit})</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Quantity</Label><Input type="number" min={1} value={txForm.qty} onChange={e => setTxForm(p => ({ ...p, qty: parseFloat(e.target.value) || 0 }))} /></div>
            <div><Label>Notes</Label><Input value={txForm.notes} onChange={e => setTxForm(p => ({ ...p, notes: e.target.value }))} placeholder="Optional notes" /></div>
          </div>
          <DialogFooter><Button onClick={saveTransaction}>{txForm.transaction_type === 'use' ? 'Record Usage' : 'Record Restock'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
