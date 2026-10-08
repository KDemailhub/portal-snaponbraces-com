/**
 * ItemRequestsReview — shop managers review items shoppers asked for.
 * Approve creates the Shop product (name/category editable); reject needs a reason.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, ExternalLink, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { formatDateTime } from '@/lib/utils';
import { formatMoney } from '@/lib/money';
import { decideShopItemRequest, archiveShopItemRequest, deleteShopRequestImage, purgeShopItemRequest } from '@/lib/shop-item-request.functions';
import { useRequestImageUrls } from './useRequestImageUrls';
import { useRole } from '@/hooks/useRole';
import { listCategories, type ProductCategory } from '@/services/storefront';
import { STATUS_LABEL, STATUS_VARIANT, type ItemRequestRow } from './MyItemRequests';

const NEW_CAT = '__new';
const NO_CAT = '__none';

export default function ItemRequestsReview({ onChanged }: { onChanged?: () => void }) {
  const [rows, setRows] = useState<ItemRequestRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [cats, setCats] = useState<ProductCategory[]>([]);
  const [filter, setFilter] = useState<'pending' | 'all' | 'archived'>('pending');
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<ItemRequestRow | null>(null);

  const load = useCallback(async () => {
    let q = (supabase as any).from('shop_item_requests').select('*').order('created_at', { ascending: false }).limit(500);
    if (filter === 'archived') q = q.not('archived_at', 'is', null);
    else q = q.is('archived_at', null);
    if (filter === 'pending') q = q.eq('status', 'pending');
    const [{ data, error }, c] = await Promise.all([q, listCategories().catch(() => [])]);
    if (error) toast.error(error.message);
    const list = (data ?? []) as ItemRequestRow[];
    setRows(list); setCats(c);
    const ids = [...new Set(list.map((r) => r.requested_by))];
    if (ids.length) {
      const { data: profs } = await supabase.from('profiles').select('user_id, display_name, email').in('user_id', ids).limit(1000);
      setNames(Object.fromEntries((profs ?? []).map((p: any) => [p.user_id, p.display_name || p.email || 'User'])));
    }
    setLoading(false);
  }, [filter]);
  useEffect(() => { setLoading(true); void load(); }, [load]);
  const thumbs = useRequestImageUrls(rows.map((r) => r.images[0]).filter(Boolean));

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Button size="sm" variant={filter === 'pending' ? 'default' : 'outline'} onClick={() => setFilter('pending')}>Waiting</Button>
        <Button size="sm" variant={filter === 'all' ? 'default' : 'outline'} onClick={() => setFilter('all')}>All</Button>
        <Button size="sm" variant={filter === 'archived' ? 'default' : 'outline'} onClick={() => setFilter('archived')}>Archived</Button>
      </div>
      {loading ? <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>
        : rows.length === 0 ? <p className="text-xs text-muted-foreground py-6 text-center">No item requests.</p>
        : rows.map((r) => (
          <Card key={r.id} className="p-2 flex items-center gap-3 cursor-pointer hover:bg-accent/30" onClick={() => setOpen(r)}>
            {r.images[0] && thumbs[r.images[0]] ? <img src={thumbs[r.images[0]]} alt="" className="h-10 w-10 rounded object-cover border" /> : <div className="h-10 w-10 rounded border bg-muted" />}
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{r.item_name}</div>
              <div className="text-[11px] text-muted-foreground truncate">{names[r.requested_by] ?? '…'} · {formatDateTime(r.created_at)} · Qty {r.quantity}</div>
            </div>
            <Badge variant={STATUS_VARIANT[r.status]}>{STATUS_LABEL[r.status]}</Badge>
          </Card>
        ))}
      <ReviewSheet row={open} cats={cats} requester={open ? names[open.requested_by] : ''} onClose={() => setOpen(null)}
        onDone={() => { setOpen(null); void load(); onChanged?.(); }} />
    </div>
  );
}

function ReviewSheet({ row, cats, requester, onClose, onDone }: {
  row: ItemRequestRow | null; cats: ProductCategory[]; requester?: string; onClose: () => void; onDone: () => void;
}) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [catId, setCatId] = useState(NO_CAT);
  const [newCat, setNewCat] = useState('');
  const [price, setPrice] = useState('');
  const [freight, setFreight] = useState('0');
  const [kind, setKind] = useState<'physical' | 'service'>('physical');
  const [images, setImages] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<'all' | 'requester' | 'pick'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [stockId, setStockId] = useState(NO_CAT);
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [stock, setStock] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (!row) return;
    setName(row.item_name); setDesc(row.description ?? '');
    const sugg = row.suggested_category_id && cats.some((c) => c.id === row.suggested_category_id) ? row.suggested_category_id : null;
    setCatId(sugg ?? (row.suggested_category_name ? NEW_CAT : NO_CAT));
    setNewCat(row.suggested_category_name ?? '');
    setPrice(row.currency === 'USD' && row.expected_price != null ? String(row.expected_price) : '');
    setFreight('0'); setKind('physical'); setImages(row.images); setNotes('');
    const reqOrg = (row as { org_id?: string | null }).org_id ?? null;
    setScope('all'); setPicked(reqOrg ? [reqOrg] : []); setStockId(NO_CAT);
  }, [row, cats]);

  useEffect(() => {
    if (!row) return;
    void (async () => {
      const [o, s] = await Promise.all([
        supabase.from('organisations').select('id, name').is('archived_at' as never, null).order('name').limit(500),
        supabase.from('inventory_items').select('id, name').is('org_id', null).order('name').limit(1000),
      ]);
      setOrgs((o.data ?? []) as { id: string; name: string }[]);
      setStock((s.data ?? []) as { id: string; name: string }[]);
    })();
  }, [row]);
  const requesterOrg = (row as { org_id?: string | null } | null)?.org_id ?? null;
  const visibleIds = scope === 'all' ? null : scope === 'requester' ? (requesterOrg ? [requesterOrg] : []) : picked;
  const scopeLabel = scope === 'all' ? 'every organisation with Shop access'
    : (visibleIds ?? []).map((id) => orgs.find((o) => o.id === id)?.name ?? 'the requesting clinic').join(', ') || 'no one yet';

  const { isAdmin } = useRole();
  const urls = useRequestImageUrls(row?.images ?? []);
  const archived = Boolean((row as { archived_at?: string | null } | null)?.archived_at);
  const pending = row?.status === 'pending' && !archived;

  const act = async (fn: () => Promise<unknown>, ok: string, close = true) => {
    setBusy(true);
    try { await fn(); toast.success(ok); if (close) onDone(); }
    catch (e) {
      const c = (e as Error).message;
      toast.error(c === 'forbidden' ? 'Only an administrator can do this.' : c === 'archive_first' ? 'Archive the request first.' : 'Could not save.');
    } finally { setBusy(false); }
  };
  const approvedCat = useMemo(() => cats.find((c) => c.id === catId)?.name, [cats, catId]);

  const decide = async (action: 'approve' | 'reject') => {
    if (!row) return;
    if (action === 'reject' && !notes.trim()) { toast.error('Add a reason so the requester knows why.'); return; }
    if (action === 'approve') {
      if (!name.trim()) { toast.error('Name is required.'); return; }
      if (price === '' || Number(price) < 0) { toast.error('Set the Shop price in USD.'); return; }
      if (catId === NEW_CAT && !newCat.trim()) { toast.error('Name the new category, or pick one.'); return; }
      if (visibleIds && visibleIds.length === 0) { toast.error('Choose at least one organisation that can see it.'); return; }
    }
    setBusy(true);
    try {
      await decideShopItemRequest({ data: {
        id: row.id, action, admin_notes: notes.trim() || null,
        product: action === 'approve' ? {
          name, description: desc, kind, images,
          category_id: catId !== NEW_CAT && catId !== NO_CAT ? catId : null,
          new_category_name: catId === NEW_CAT ? newCat : null,
          base_price: Number(price), freight_per_unit: Number(freight) || 0,
          visible_org_ids: visibleIds,
          inventory_item_id: kind === 'physical' && stockId !== NO_CAT ? stockId : null,
        } : undefined,
      } });
      toast.success(action === 'approve' ? 'Approved and added to the Shop' : 'Request declined');
      onDone();
    } catch (e) {
      const c = (e as Error).message;
      toast.error(c === 'already_decided' ? 'Someone already decided this request.' : c === 'forbidden' ? 'You cannot review shop requests.' : 'Could not save the decision.');
      if (c === 'already_decided') onDone();
    } finally { setBusy(false); }
  };

  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader><SheetTitle>Item request</SheetTitle></SheetHeader>
        {row && (
          <div className="space-y-3 py-3 text-sm">
            <Card className="p-3 space-y-1 bg-muted/30">
              <div className="text-xs text-muted-foreground">Asked by {requester} · {formatDateTime(row.created_at)}</div>
              <div className="font-medium break-words">{row.item_name}</div>
              {row.description && <p className="text-xs whitespace-pre-wrap break-words">{row.description}</p>}
              <div className="text-xs">Qty {row.quantity}{row.expected_price != null ? ` · Expected ${formatMoney(row.expected_price, row.currency)} each` : ''}</div>
              {(row.suggested_category_name || row.suggested_category_id) && (
                <div className="text-xs">Suggested category: {row.suggested_category_name ?? cats.find((c) => c.id === row.suggested_category_id)?.name ?? '—'}</div>
              )}
              {row.note && <p className="text-xs">Message: {row.note}</p>}
              {row.reference_urls.map((u) => (
                <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="text-xs text-primary flex items-center gap-1 break-all">
                  <ExternalLink className="h-3 w-3 shrink-0" /> {u}
                </a>
              ))}
              {row.status !== 'pending' && row.admin_notes && <p className="text-xs">Review note: {row.admin_notes}</p>}
            </Card>

            {pending ? (
              <>
                <div><Label>Shop name</Label><Input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></div>
                <div><Label>Description</Label><Textarea value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>Category</Label>
                    <Select value={catId} onValueChange={setCatId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_CAT}>Uncategorised</SelectItem>
                        {cats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                        <SelectItem value={NEW_CAT}>New category…</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Kind</Label>
                    <Select value={kind} onValueChange={(v) => setKind(v as 'physical' | 'service')}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="physical">Physical</SelectItem><SelectItem value="service">Service</SelectItem></SelectContent>
                    </Select>
                  </div>
                </div>
                {catId === NEW_CAT && <div><Label>New category name</Label><Input value={newCat} maxLength={120} onChange={(e) => setNewCat(e.target.value)} /></div>}
                <div className="grid grid-cols-2 gap-2">
                  <div><Label>Shop price (USD)</Label><Input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
                  <div><Label>Freight per unit (USD)</Label><Input type="number" min={0} step="0.01" value={freight} onChange={(e) => setFreight(e.target.value)} /></div>
                </div>
                {images.length > 0 && (
                  <div>
                    <Label>Photos to use in the Shop</Label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {images.map((src) => (
                        <button key={src} type="button" title="Click to leave this photo out" onClick={() => setImages((im) => im.filter((x) => x !== src))}
                          className="h-16 w-16 rounded border overflow-hidden"><img src={urls[src] ?? ''} alt="" className="h-full w-full object-cover" /></button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="space-y-1">
                  <Label>Who can see it in the Shop</Label>
                  <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Every organisation</SelectItem>
                      {requesterOrg && <SelectItem value="requester">Only the requesting clinic</SelectItem>}
                      <SelectItem value="pick">Chosen organisations…</SelectItem>
                    </SelectContent>
                  </Select>
                  {scope === 'pick' && (
                    <div className="flex flex-wrap gap-3 pt-1">
                      {orgs.map((o) => (
                        <label key={o.id} className="flex items-center gap-2 text-xs">
                          <input type="checkbox" checked={picked.includes(o.id)}
                            onChange={() => setPicked((p) => p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id])} />
                          {o.name}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                {kind === 'physical' && (
                  <div>
                    <Label>Track as stock</Label>
                    <Select value={stockId} onValueChange={setStockId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_CAT}>Shop only — not tracked as stock</SelectItem>
                        {stock.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground mt-1">Linked items are added to the clinic's stock when the order is marked received.</p>
                  </div>
                )}
                <div><Label>Note to requester (required to decline)</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
                <p className="text-[11px] text-muted-foreground">
                  Approving adds “{name || '…'}” to the Shop{approvedCat ? ` under ${approvedCat}` : catId === NEW_CAT && newCat ? ` under a new category “${newCat}”` : ''} for {scopeLabel}. You can add more options afterwards from Products.
                </p>
                <div className="flex justify-end gap-2 pt-2 border-t">
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => decide('reject')}>Decline</Button>
                  <Button size="sm" disabled={busy} onClick={() => decide('approve')}>{busy ? 'Saving…' : 'Approve & add to Shop'}</Button>
                </div>
              </>
            ) : (
              <Badge variant={STATUS_VARIANT[row.status]}>{archived ? 'Archived' : STATUS_LABEL[row.status]}</Badge>
            )}

            {row.images.length > 0 && !pending && (
              <div>
                <Label>Request photos (private)</Label>
                <div className="flex flex-wrap gap-2 mt-1">
                  {row.images.map((src) => (
                    <div key={src} className="relative h-16 w-16 rounded border overflow-hidden">
                      <img src={urls[src] ?? ''} alt="" className="h-full w-full object-cover" />
                      {isAdmin && (
                        <button type="button" aria-label="Delete photo" disabled={busy}
                          className="absolute top-0 right-0 bg-background/80 rounded-bl p-0.5"
                          onClick={() => act(() => deleteShopRequestImage({ data: { id: row.id, path: src } }), 'Photo deleted')}>
                          <Trash2 className="h-3 w-3 text-destructive" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t">
              {archived ? (
                <>
                  <Button variant="outline" size="sm" disabled={busy}
                    onClick={() => act(() => archiveShopItemRequest({ data: { id: row.id, restore: true } }), 'Restored')}>Restore</Button>
                  {isAdmin && (
                    <Button variant="destructive" size="sm" disabled={busy}
                      onClick={() => {
                        if (!window.confirm('Permanently delete this request and its photos? This cannot be undone. Any Shop product already created stays.')) return;
                        void act(() => purgeShopItemRequest({ data: { id: row.id } }), 'Permanently deleted');
                      }}>Delete permanently</Button>
                  )}
                </>
              ) : (
                <Button variant="ghost" size="sm" disabled={busy}
                  onClick={() => act(() => archiveShopItemRequest({ data: { id: row.id } }), 'Archived')}>Archive</Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
