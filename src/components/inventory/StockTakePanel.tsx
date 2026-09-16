/**
 * Stock take: physical count vs expected stock.
 *
 * Recipes and manual movements only *predict* stock. A count is the truth.
 * Applying a count writes one reason-stamped correction movement per item that
 * differs (count_gain / count_loss) and sets stock to the counted number.
 * Nothing is overwritten — corrections are append-only history.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { ClipboardList, Plus, Search, CheckCircle2 } from 'lucide-react';

interface Item { id: string; name: string; unit: string | null; current_stock: number | null; }
interface Take { id: string; label: string; notes: string | null; status: string; created_at: string; applied_at: string | null; }
interface Line { id: string; item_id: string; expected_qty: number; counted_qty: number | null; reason: string | null; }

export default function StockTakePanel({ items, canManage, onApplied }: { items: Item[]; canManage: boolean; onApplied: () => void }) {
  const { user } = useAuth();
  const [takes, setTakes] = useState<Take[]>([]);
  const [loading, setLoading] = useState(true);
  const [openTake, setOpenTake] = useState<Take | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [lineSearch, setLineSearch] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const createGuard = useSubmitGuard();
  const applyGuard = useSubmitGuard();

  const itemById = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);

  const load = async () => {
    const { data, error } = await supabase.from('stock_takes').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) { toast.error('Could not load stock takes'); setLoading(false); return; }
    setTakes((data as any) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const openDetail = async (t: Take) => {
    const { data, error } = await supabase.from('stock_take_lines').select('*').eq('stock_take_id', t.id);
    if (error) { toast.error('Could not load counted items'); return; }
    setLines((data as any) || []);
    setLineSearch('');
    setOpenTake(t);
  };

  const createTake = async () => {
    if (!newLabel.trim()) { toast.error('Give the count a name'); return; }
    const { data, error } = await supabase.from('stock_takes')
      .insert({ label: newLabel.trim(), notes: newNotes || null, created_by: user?.id })
      .select().single();
    if (error) { toast.error('Could not start count: ' + error.message); return; }
    const payload = items.map(i => ({ stock_take_id: (data as any).id, item_id: i.id, expected_qty: Number(i.current_stock || 0) }));
    if (payload.length) {
      const { error: lErr } = await supabase.from('stock_take_lines').insert(payload as any);
      if (lErr) { toast.error('Could not list items: ' + lErr.message); return; }
    }
    toast.success('Count started');
    setNewOpen(false); setNewLabel(''); setNewNotes('');
    await load();
    await openDetail(data as any);
  };

  const saveLine = async (line: Line, counted: string, reason?: string) => {
    const value = counted === '' ? null : Number(counted);
    setLines(prev => prev.map(l => l.id === line.id ? { ...l, counted_qty: value, reason: reason ?? l.reason } : l));
    const { error } = await supabase.from('stock_take_lines')
      .update({ counted_qty: value, reason: reason ?? line.reason })
      .eq('id', line.id);
    if (error) toast.error('Could not save count');
  };

  const applyTake = async () => {
    if (!openTake) return;
    const { data, error } = await supabase.rpc('apply_stock_take', { _take_id: openTake.id });
    if (error) { toast.error('Could not apply count: ' + error.message); return; }
    const res = (data as any) || {};
    toast.success(`Applied — ${res.corrections ?? 0} correction(s), ${res.matched ?? 0} item(s) already matched`);
    setOpenTake(null);
    await load();
    onApplied();
  };

  const visibleLines = useMemo(() => {
    const q = lineSearch.trim().toLowerCase();
    const rows = lines.map(l => ({ ...l, item: itemById.get(l.item_id) }));
    return q ? rows.filter(r => (r.item?.name || '').toLowerCase().includes(q)) : rows;
  }, [lines, lineSearch, itemById]);

  const counted = lines.filter(l => l.counted_qty !== null);
  const variances = counted.filter(l => Number(l.counted_qty) !== Number(itemById.get(l.item_id)?.current_stock || 0));

  if (loading) return <p className="text-sm text-muted-foreground p-4">Loading counts…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground max-w-xl">
          A count compares what the app expects with what you physically have. Applying it records the difference as a
          reason-stamped correction — billing is never touched.
        </p>
        {canManage && (
          <Button size="sm" onClick={() => setNewOpen(true)}><Plus className="h-4 w-4 mr-1" />New count</Button>
        )}
      </div>

      {takes.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No stock counts yet" description="Start a count to check physical stock against expected stock." />
      ) : (
        <Card>
          <CardContent className="p-0 divide-y">
            {takes.map(t => (
              <div key={t.id} className="flex items-center gap-3 p-3 hover:bg-muted/50 cursor-pointer" onClick={() => openDetail(t)}>
                <ClipboardList className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium truncate">{t.label}</span>
                    <Badge variant={t.status === 'applied' ? 'secondary' : 'outline'} className="text-[10px] capitalize">{t.status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Started {format(new Date(t.created_at), 'dd/MM/yyyy HH:mm')}
                    {t.applied_at ? ` · applied ${format(new Date(t.applied_at), 'dd/MM/yyyy HH:mm')}` : ''}
                  </p>
                </div>
                {t.status === 'applied' && <CheckCircle2 className="h-4 w-4 text-success shrink-0" />}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* New count */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New stock count</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Name</Label><Input value={newLabel} onChange={e => setNewLabel(e.target.value)} placeholder="e.g. September month-end count" /></div>
            <div><Label>Notes</Label><Input value={newNotes} onChange={e => setNewNotes(e.target.value)} placeholder="Optional" /></div>
            <p className="text-xs text-muted-foreground">All {items.length} items will be listed with their expected quantity. Leave an item blank to skip it.</p>
          </div>
          <DialogFooter>
            <SubmitButton busy={createGuard.busy} stage={createGuard.stage} onClick={() => createGuard.run(createTake)}>Start count</SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Count detail */}
      <Dialog open={!!openTake} onOpenChange={o => { if (!o) setOpenTake(null); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{openTake?.label}</DialogTitle></DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9 h-9" placeholder="Search items…" value={lineSearch} onChange={e => setLineSearch(e.target.value)} />
          </div>
          <div className="max-h-[50vh] overflow-y-auto divide-y">
            {visibleLines.map(l => {
              const expected = Number(l.item?.current_stock || 0);
              const diff = l.counted_qty === null ? null : Number(l.counted_qty) - expected;
              const editable = openTake?.status === 'draft' && canManage;
              return (
                <div key={l.id} className="grid grid-cols-12 gap-2 items-center py-2">
                  <div className="col-span-4 min-w-0">
                    <p className="text-sm truncate">{l.item?.name || 'Unknown item'}</p>
                    <p className="text-[10px] text-muted-foreground">Expected {expected} {l.item?.unit || ''}</p>
                  </div>
                  <div className="col-span-3">
                    <Input
                      type="number" className="h-8" placeholder="Counted" disabled={!editable}
                      value={l.counted_qty === null ? '' : String(l.counted_qty)}
                      onChange={e => saveLine(l, e.target.value)}
                    />
                  </div>
                  <div className="col-span-2 text-sm font-mono">
                    {diff === null ? <span className="text-muted-foreground">—</span>
                      : diff === 0 ? <span className="text-muted-foreground">0</span>
                      : <span className={diff > 0 ? 'text-success' : 'text-destructive'}>{diff > 0 ? '+' : ''}{diff}</span>}
                  </div>
                  <div className="col-span-3">
                    <Input className="h-8" placeholder="Reason" disabled={!editable}
                      value={l.reason || ''} onChange={e => saveLine(l, l.counted_qty === null ? '' : String(l.counted_qty), e.target.value)} />
                  </div>
                </div>
              );
            })}
            {visibleLines.length === 0 && <p className="text-sm text-muted-foreground py-6 text-center">No items match that search.</p>}
          </div>
          <div className="text-xs text-muted-foreground">
            {counted.length} of {lines.length} items counted · {variances.length} differ from expected
          </div>
          {openTake?.status === 'draft' && canManage && (
            <DialogFooter>
              <SubmitButton busy={applyGuard.busy} stage={applyGuard.stage} onClick={() => applyGuard.run(applyTake)}>
                Apply count ({variances.length} correction{variances.length === 1 ? '' : 's'})
              </SubmitButton>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
