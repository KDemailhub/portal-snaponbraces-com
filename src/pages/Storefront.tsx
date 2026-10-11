/**
 * Storefront — admin surface for the sellable product catalog.
 *
 * Tabs:
 *   • Categories — flat editable list (hierarchy supported via parent_id picker).
 *   • Products   — list + right-side editor sheet with variants inline.
 *
 * This is intentionally separate from the clinical Catalogue page (which
 * manages presets, procedures, inventory items) so sellable-product growth
 * doesn't force schema changes on the clinical side.
 */
import { useEffect, useMemo, useState } from 'react';
import { internalVariantSku } from '@/lib/catalogue-search';
import { checkUpload } from '@/lib/upload-limits';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { Link } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Plus, Trash2, Package, FolderTree, FileText, Upload, ImagePlus, PackagePlus } from 'lucide-react';
import ItemRequestsReview from '@/components/shop/ItemRequestsReview';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import {
  listCategories, upsertCategory, deleteCategory,
  listProducts, upsertProduct, deleteProduct,
  listVariants, upsertVariant, deleteVariant,
  type ProductCategory, type Product, type ProductVariant,
} from '@/services/storefront';

export default function Storefront() {
  const [tab, setTab] = useState('products');
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'requests') setTab('requests'); }, []);
  const [pending, setPending] = useState(0);
  const countPending = () => (supabase as any).from('shop_item_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')
    .then(({ count }: { count: number | null }) => setPending(count ?? 0));
  useEffect(() => { void countPending(); }, []);
  const [productsKey, setProductsKey] = useState(0);
  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Storefront</h1>
          <p className="text-xs text-muted-foreground">Sellable products, variants, and pricing for estimates & invoices.</p>
        </div>
        <Button asChild size="sm" variant="outline" className="gap-1">
          <Link to="/billing/estimate/new"><FileText className="h-3.5 w-3.5" /> New Estimate</Link>
        </Button>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="products" className="gap-1"><Package className="h-3.5 w-3.5" /> Products</TabsTrigger>
          <TabsTrigger value="categories" className="gap-1"><FolderTree className="h-3.5 w-3.5" /> Categories</TabsTrigger>
          <TabsTrigger value="requests" className="gap-1"><PackagePlus className="h-3.5 w-3.5" /> Item requests
            {pending > 0 && <Badge variant="destructive" className="ml-1 h-4 px-1 text-[10px]">{pending}</Badge>}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="products"><ProductsTab key={productsKey} /></TabsContent>
        <TabsContent value="requests"><ItemRequestsReview onChanged={() => { void countPending(); setProductsKey((k) => k + 1); }} /></TabsContent>
        <TabsContent value="categories"><CategoriesTab /></TabsContent>
      </Tabs>
    </div>
  );
}

/* ------------------------------ Categories ------------------------------ */

function CategoriesTab() {
  const [rows, setRows] = useState<ProductCategory[]>([]);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');

  const refresh = () => listCategories().then(setRows).catch(e => toast.error(e.message));
  useEffect(() => { refresh(); }, []);

  const add = async () => {
    if (!newName.trim()) return;
    setBusy(true);
    try { await upsertCategory({ name: newName.trim() }); setNewName(''); refresh(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  const save = async (row: ProductCategory) => {
    try { await upsertCategory(row); toast.success('Saved'); refresh(); }
    catch (e: any) { toast.error(e.message); }
  };

  const remove = async (row: ProductCategory) => {
    if (!confirm(`Delete "${row.name}"?`)) return;
    try { await deleteCategory(row.id); refresh(); }
    catch (e: any) { toast.error(e.message); }
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input placeholder="New category name" value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
        <Button size="sm" onClick={add} disabled={busy || !newName.trim()} className="gap-1"><Plus className="h-3.5 w-3.5" /> Add</Button>
      </div>
      <div className="space-y-2">
        {rows.map(r => (
          <Card key={r.id} className="p-2 flex items-center gap-2">
            <Input className="flex-1" value={r.name} onChange={e => setRows(rs => rs.map(x => x.id === r.id ? { ...x, name: e.target.value } : x))} onBlur={() => save(r)} />
            <Select value={r.parent_id ?? '__none'} onValueChange={v => { const next = { ...r, parent_id: v === '__none' ? null : v }; setRows(rs => rs.map(x => x.id === r.id ? next : x)); save(next); }}>
              <SelectTrigger className="w-48 h-8 text-xs"><SelectValue placeholder="Parent" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">No parent</SelectItem>
                {rows.filter(x => x.id !== r.id).map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1 text-xs">
              <Switch checked={r.is_active} onCheckedChange={v => save({ ...r, is_active: v })} />
              <span>Active</span>
            </div>
            <Button size="icon" variant="ghost" onClick={() => remove(r)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
          </Card>
        ))}
        {rows.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">No categories yet.</p>}
      </div>
    </div>
  );
}

/* -------------------------------- Products ------------------------------- */

function ProductsTab() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cats, setCats] = useState<ProductCategory[]>([]);
  const [editId, setEditId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');

  const refresh = async () => {
    const [p, c] = await Promise.all([listProducts(), listCategories()]);
    setProducts(p); setCats(c);
  };
  useEffect(() => { refresh(); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? products.filter(p => [p.name, p.description, cats.find(c => c.id === p.category_id)?.name].filter(Boolean).join(' ').toLowerCase().includes(q)) : products;
  }, [products, search]);

  const catName = (id: string | null) => cats.find(c => c.id === id)?.name ?? '—';

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input className="flex-1" placeholder="Search products" value={search} onChange={e => setSearch(e.target.value)} />
        <Button size="sm" onClick={() => setCreating(true)} className="gap-1"><Plus className="h-3.5 w-3.5" /> New product</Button>
      </div>
      <div className="grid gap-2">
        {filtered.map(p => (
          <Card key={p.id} className="p-2 flex items-center gap-3 cursor-pointer hover:bg-accent/30" onClick={() => setEditId(p.id)}>
            {p.images?.[0] ? (
              <img src={p.images[0]} alt="" className="h-10 w-10 rounded object-cover border" />
            ) : (
              <div className="h-10 w-10 rounded border bg-muted flex items-center justify-center text-muted-foreground">
                <ImagePlus className="h-4 w-4" />
              </div>
            )}
            <div className="flex-1">
              <div className="text-sm font-medium">{p.name}</div>
              <div className="text-[11px] text-muted-foreground">{catName(p.category_id)} · {p.kind} · {p.is_active ? 'Active' : 'Inactive'}</div>
            </div>
            <div className="text-sm tabular-nums">{p.base_price}</div>
          </Card>
        ))}
        {filtered.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">No products.</p>}
      </div>

      <ProductEditor
        open={creating || !!editId}
        productId={editId}
        categories={cats}
        onClose={() => { setCreating(false); setEditId(null); }}
        onSaved={refresh}
      />
    </div>
  );
}

/* --------------------------- Product editor sheet ------------------------- */

function ProductEditor({ open, productId, categories, onClose, onSaved }: {
  open: boolean;
  productId: string | null;
  categories: ProductCategory[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [p, setP] = useState<Partial<Product>>({ name: '', kind: 'physical', base_price: 0, freight_per_unit: 0, is_active: true, tax_rule: { mode: 'exclusive', rates: [] }, images: [] });
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [busy, setBusy] = useState(false);
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [stockItems, setStockItems] = useState<{ id: string; name: string; unit: string | null }[]>([]);
  useEffect(() => {
    if (!open) return;
    void supabase.from('organisations').select('id, name').is('archived_at', null).order('name').limit(500)
      .then(({ data }) => setOrgs((data ?? []) as { id: string; name: string }[]));
    // Shop items link to central stock; clinic rooms are credited from it on receipt.
    void (supabase as any).from('inventory_items').select('id, name, unit').is('org_id', null).order('name').limit(1000)
      .then(({ data }: { data: { id: string; name: string; unit: string | null }[] | null }) => setStockItems(data ?? []));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!productId) {
      setP({ name: '', kind: 'physical', base_price: 0, freight_per_unit: 0, is_active: true, tax_rule: { mode: 'exclusive', rates: [] }, images: [] });
      setVariants([]);
      return;
    }
    (async () => {
      const prod = await import('@/services/storefront').then(m => m.getProduct(productId));
      if (prod) setP(prod);
      const vs = await listVariants(productId);
      setVariants(vs);
    })();
  }, [open, productId]);

  const save = async () => {
    if (!p.name?.trim()) { toast.error('Name required'); return; }
    if (Array.isArray(p.visible_org_ids) && p.visible_org_ids.length === 0) { toast.error('Pick at least one organisation that can see this product'); return; }
    if (variants.some(v => !v.name.trim())) { toast.error('Every variant needs a name'); return; }
    setBusy(true);
    try {
      const saved = await upsertProduct(p as any);
      // Persist variant additions/edits keyed by product_id.
      for (const v of variants) {
        await upsertVariant({ ...v, sku: v.sku?.trim() || internalVariantSku(v.id), product_id: saved.id });
      }
      toast.success('Saved');
      onSaved(); onClose();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!productId) return;
    if (!confirm('Delete this product? Variants will be removed too.')) return;
    try { await deleteProduct(productId); toast.success('Deleted'); onSaved(); onClose(); }
    catch (e: any) { toast.error(e.message); }
  };

  const addVariant = () => setVariants(vs => [...vs, { id: crypto.randomUUID(), product_id: productId ?? '', name: '', attributes: {}, price_override: null, freight_override: null, sku: null, stock_qty: null, inventory_item_id: null, is_active: true, sort_order: vs.length } as ProductVariant]);

  const uploadImages = async (files: FileList | null, variantId?: string) => {
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    for (const f of Array.from(files)) {
      const problem = checkUpload('product-images', f);
      if (problem) { toast.error(problem); continue; }
      const ext = f.name.split('.').pop() || 'jpg';
      const key = `products/${productId ?? 'new'}/${variantId ?? 'general'}/${crypto.randomUUID()}.${ext}`;
      let safe: File;
      try { safe = await snapshotPickedFile(f); }
      catch (e) { toast.error(friendlyUploadError(e, f.name)); continue; }
      const { error } = await supabase.storage.from('product-images').upload(key, safe, { cacheControl: '3600', upsert: false });
      if (error) { toast.error(friendlyUploadError(error, f.name)); continue; }
      const { data } = supabase.storage.from('product-images').getPublicUrl(key);
      urls.push(data.publicUrl);
    }
    if (urls.length) {
      if (variantId) setVariants(vs => vs.map(v => v.id === variantId ? { ...v, images: [...(v.images ?? []), ...urls] } : v));
      else setP(prev => ({ ...prev, images: [...(prev.images ?? []), ...urls] }));
    }
  };

  const removeImage = (url: string) => setP(prev => ({ ...prev, images: (prev.images ?? []).filter(u => u !== url) }));

  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader><SheetTitle>{productId ? 'Edit product' : 'New product'}</SheetTitle></SheetHeader>
        <div className="space-y-3 py-3">
          <div><Label>Name</Label><Input value={p.name ?? ''} onChange={e => setP({ ...p, name: e.target.value })} /></div>
          <div><Label>Description</Label><Textarea value={p.description ?? ''} onChange={e => setP({ ...p, description: e.target.value })} /></div>
          <div>
            <Label>Images</Label>
            <p className="text-[11px] text-muted-foreground mb-1">Shown as thumbnails on estimates &amp; proformas — click expands the full gallery. Not part of Global Assets.</p>
            <div className="flex flex-wrap gap-2">
              {(p.images ?? []).map(src => (
                <div key={src} className="relative h-16 w-16 rounded border overflow-hidden group">
                  <img src={src} alt="" className="h-full w-full object-cover" />
                  <Button type="button" size="icon" variant="ghost" onClick={() => removeImage(src)} className="absolute top-0 right-0 h-6 w-6 bg-background/80" aria-label="Remove product photo">
                    <Trash2 className="h-3 w-3 text-destructive" />
                  </Button>
                </div>
              ))}
              <label className="h-16 w-16 rounded border border-dashed flex items-center justify-center cursor-pointer hover:bg-accent/40" title="Upload images">
                <Upload className="h-4 w-4 text-muted-foreground" />
                <input type="file" accept="image/*" multiple className="hidden" onChange={e => uploadImages(e.target.files)} />
              </label>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Category</Label>
              <SearchableSelect
                value={p.category_id ?? '__none'}
                onValueChange={v => setP({ ...p, category_id: v === '__none' ? null : v })}
                searchPlaceholder="Search categories…"
                options={[{ value: '__none', label: 'Uncategorised' }, ...categories.map(c => ({ value: c.id, label: c.name }))]}
              />
            </div>
            <div>
              <Label>Kind</Label>
              <Select value={p.kind ?? 'physical'} onValueChange={v => setP({ ...p, kind: v as any })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="physical">Physical</SelectItem>
                  <SelectItem value="service">Service</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><Label>Base price</Label><Input type="number" step="0.01" value={p.base_price ?? 0} onChange={e => setP({ ...p, base_price: Number(e.target.value) })} /></div>
            <div><Label>Freight per unit</Label><Input type="number" step="0.01" value={p.freight_per_unit ?? 0} onChange={e => setP({ ...p, freight_per_unit: Number(e.target.value) })} /></div>
          </div>
          <div className="flex items-center gap-2">
            <Switch checked={p.is_active ?? true} onCheckedChange={v => setP({ ...p, is_active: v })} />
            <span className="text-sm">Active</span>
          </div>
          <div className="border-t pt-3 space-y-2">
            <h3 className="text-sm font-semibold">Who can see this in the Shop</h3>
            <div className="flex items-center gap-2">
              <Switch checked={p.visible_org_ids == null} onCheckedChange={all => setP({ ...p, visible_org_ids: all ? null : [] })} />
              <span className="text-sm">Every organisation</span>
            </div>
            {p.visible_org_ids != null ? (
              <div className="flex flex-wrap gap-3">
                {orgs.map(o => {
                  const on = (p.visible_org_ids ?? []).includes(o.id);
                  return (
                    <label key={o.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={on} onChange={() => setP(prev => { const cur = prev.visible_org_ids ?? []; const next = on ? cur.filter((x: string) => x !== o.id) : [...cur, o.id]; return { ...prev, visible_org_ids: next }; })} />
                      {o.name}
                    </label>
                  );
                })}
                {(p.visible_org_ids ?? []).length === 0 && <p className="text-xs text-destructive w-full">Pick at least one organisation, or switch on "Every organisation".</p>}
              </div>
            ) : null}
          </div>

          <div className="border-t pt-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold">Variants</h3>
              <Button size="sm" variant="outline" onClick={addVariant} className="gap-1"><Plus className="h-3.5 w-3.5" /> Add variant</Button>
            </div>
            <div className="space-y-2">
              {variants.map((v, i) => (
                <div key={v.id} className="rounded border p-2 space-y-1">
                <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_90px_90px_80px_40px] gap-1 items-center">
                  <Input placeholder="Variant name" value={v.name} onChange={e => setVariants(vs => vs.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  <Input type="number" placeholder="Price" value={v.price_override ?? ''} onChange={e => setVariants(vs => vs.map((x, j) => j === i ? { ...x, price_override: e.target.value === '' ? null : Number(e.target.value) } : x))} />
                  <Input placeholder="SKU" value={v.sku ?? ''} onChange={e => setVariants(vs => vs.map((x, j) => j === i ? { ...x, sku: e.target.value } : x))} />
                  <Input type="number" placeholder="Stock" value={v.stock_qty ?? ''} onChange={e => setVariants(vs => vs.map((x, j) => j === i ? { ...x, stock_qty: e.target.value === '' ? null : Number(e.target.value) } : x))} />
                  <Button size="icon" variant="ghost" onClick={async () => {
                    if (v.id && productId) { try { await deleteVariant(v.id); } catch {} }
                    setVariants(vs => vs.filter((_, j) => j !== i));
                  }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </div>
                <Textarea aria-label={`${v.name || 'Variant'} description`} placeholder="Variant details and alternative names" value={v.description ?? ''} onChange={e => setVariants(vs => vs.map(x => x.id === v.id ? { ...x, description: e.target.value } : x))} />
                <div className="flex flex-wrap gap-2 py-1">
                  {(v.images ?? []).map(src => <div key={src} className="relative h-16 w-16 rounded border">
                    <img src={src} alt={v.name} className="h-full w-full object-contain" />
                    <Button size="icon" variant="ghost" className="absolute right-0 top-0 h-6 w-6 bg-background/80" aria-label={`Remove ${v.name} photo`} onClick={() => setVariants(vs => vs.map(x => x.id === v.id ? { ...x, images: (x.images ?? []).filter(url => url !== src) } : x))}><Trash2 className="h-3 w-3" /></Button>
                  </div>)}
                  <label className="h-16 w-16 rounded border border-dashed flex items-center justify-center cursor-pointer" title="Add variant photos">
                    <Upload className="h-4 w-4 text-muted-foreground" />
                    <input type="file" accept="image/*" multiple className="hidden" aria-label={`Upload ${v.name || 'variant'} photos`} onChange={e => { void uploadImages(e.target.files, v.id); e.target.value = ''; }} />
                  </label>
                </div>
                <SearchableSelect
                  value={v.inventory_item_id ?? '__none'}
                  onValueChange={val => setVariants(vs => vs.map((x, j) => j === i ? { ...x, inventory_item_id: val === '__none' ? null : val } : x))}
                  searchPlaceholder="Search central stock items…"
                  options={[{ value: '__none', label: 'Shop only — not tracked as stock' }, ...stockItems.map(s => ({ value: s.id, label: `Stock item: ${s.name}${s.unit ? ` (${s.unit})` : ''}` }))]}
                />
                </div>
              ))}
              {variants.length === 0 && <p className="text-xs text-muted-foreground">No variants — the base product will be used as the single offering. Add a variant to link it to a stock item so received orders add to the clinic's stock.</p>}
            </div>
          </div>

          <div className="flex justify-between gap-2 pt-3 border-t">
            {productId ? <Button variant="destructive" size="sm" onClick={remove}>Delete</Button> : <div />}
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
              <Button size="sm" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}