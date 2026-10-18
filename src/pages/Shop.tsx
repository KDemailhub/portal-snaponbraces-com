/**
 * Shop — the buying side of the storefront.
 *
 * Anyone whose role carries the shop permission can browse the sellable range,
 * choose items and quantities, and send the basket. The basket becomes a SENT
 * estimate they can approve or reject straight away, priced on the server from
 * the catalogue — nothing here decides an amount.
 */
import { supabase } from '@/integrations/supabase/client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from '@/lib/router-compat';
import ProductGallery from '@/components/shop/ProductGallery';
import { catalogueMatches } from '@/lib/catalogue-search';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { LayoutGrid, List, Loader2, Minus, PackagePlus, Plus, Receipt, Search, Share2, ShoppingCart, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ReadFailure } from '@/components/ui/read-failure';
import { Notice } from '@/components/ui/notice';
import { readErrorMessage } from '@/lib/read-error';
import { formatMoney } from '@/lib/money';
import { placeShopOrder } from '@/lib/shop-order.functions';
import { usePermissions } from '@/hooks/usePermissions';
import { useCanManageCatalogue } from '@/hooks/useCanManageCatalogue';
import ShareShopLinkDialog from '@/components/shop/ShareShopLinkDialog';
import ShopItemRequestDialog from '@/components/shop/ShopItemRequestDialog';
import {
  listCategories, listProducts, listVariants, effectivePrice,
  type Product, type ProductCategory, type ProductVariant,
} from '@/services/storefront';
import { indexOrgPrices, pricingOrgFor, shopUnitPrice, type OrgPriceIndex, type OrgProductPrice } from '@/lib/shop-org-prices';

interface BasketLine {
  key: string;
  product: Product;
  variant: ProductVariant | null;
  qty: number;
}

export default function Shop() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { can } = usePermissions();
  const catalogue = useCanManageCatalogue();
  const [shareOpen, setShareOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [variantsByProduct, setVariantsByProduct] = useState<Record<string, ProductVariant[]>>({});
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  useEffect(() => { setQ(searchParams.get('q') ?? ''); }, [searchParams]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cats, prods] = await Promise.all([listCategories(), listProducts({ activeOnly: true })]);
      setCategories(cats.filter(c => c.is_active));
      setProducts(prods);
      const pairs = await Promise.all(
        prods.map(async p => [p.id, (await listVariants(p.id)).filter(v => v.is_active)] as const)
      );
      setVariantsByProduct(Object.fromEntries(pairs));
      setReadError(null);
    } catch (e) {
      setReadError(readErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Organisation Shop prices: applied when the shopper belongs to exactly one organisation
  // (the server makes the same decision, so the basket total matches the estimate).
  const [orgPrices, setOrgPrices] = useState<OrgPriceIndex | null>(null);
  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data: ids } = await supabase.rpc('user_org_ids', { _user: auth.user.id });
      const orgId = pricingOrgFor((ids ?? []) as string[]);
      if (!orgId) { setOrgPrices(null); return; }
      const { data } = await supabase.from('org_product_prices').select('product_id, variant_id, unit_price, is_active').eq('org_id', orgId).limit(1000);
      setOrgPrices(indexOrgPrices((data ?? []) as OrgProductPrice[]));
    })();
  }, []);
  const priceOf = useCallback((product: Product, variant: ProductVariant | null) => {
    const base = effectivePrice(product, variant);
    const resolved = shopUnitPrice({ product_id: product.id, variant_id: variant?.id ?? null, base_price: product.base_price, price_override: variant?.price_override ?? null }, orgPrices);
    return { ...base, unit_price: resolved.unit_price, source: resolved.source };
  }, [orgPrices]);

  const visible = useMemo(() => {
    return products.filter(p => {
      if (categoryId && p.category_id !== categoryId) return false;
      return catalogueMatches(p, variantsByProduct[p.id] ?? [], categories, q);
    });
  }, [products, variantsByProduct, categories, q, categoryId]);

  const add = (product: Product, variant: ProductVariant | null) => {
    const key = `${product.id}:${variant?.id ?? '-'}`;
    setBasket(prev => {
      const found = prev.find(l => l.key === key);
      if (found) return prev.map(l => (l.key === key ? { ...l, qty: l.qty + 1 } : l));
      return [...prev, { key, product, variant, qty: 1 }];
    });
    toast.success('Added to basket');
  };

  const setQty = (key: string, qty: number) =>
    setBasket(prev => prev.map(l => (l.key === key ? { ...l, qty: Math.max(1, Math.min(9999, qty)) } : l)));
  const remove = (key: string) => setBasket(prev => prev.filter(l => l.key !== key));

  const basketTotal = basket.reduce((sum, l) => {
    const { unit_price, freight_per_unit } = priceOf(l.product, l.variant);
    return sum + l.qty * (unit_price + freight_per_unit);
  }, 0);

  const send = async () => {
    if (basket.length === 0) return;
    setSending(true);
    setOrderError(null);
    try {
      const res = await placeShopOrder({
        data: {
          items: basket.map(l => ({ product_id: l.product.id, variant_id: l.variant?.id ?? null, qty: l.qty })),
          note: note.trim() || null,
        },
      });
      toast.success(`Estimate ${res.estimate_number ?? ''} created`, {
        description: 'Review the quantities and approve or reject it.',
      });
      setBasket([]);
      setNote('');
      navigate(`/estimate/${res.share_token}`);
    } catch (e: unknown) {
      const code = (e as Error)?.message;
      const MSG: Record<string, string> = {
        forbidden: 'Your account is not set up to place shop orders. Ask an administrator.',
        empty_basket: 'Add at least one item first.',
        item_unavailable: 'One of the items is no longer available. Remove it and try again.',
      };
      setOrderError(MSG[code] ?? (code?.startsWith('Shop seller')
        ? code : 'Could not send your basket. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="container mx-auto px-3 sm:px-4 py-4 space-y-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold">Shop</h1>
          <p className="text-xs text-muted-foreground">
            Choose items and quantities. Sending the basket creates an estimate you can approve or reject.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {can('storefront', 'create') && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setRequestOpen(true)}>
              <PackagePlus className="h-3.5 w-3.5" /> Request an item
            </Button>
          )}
          <Button asChild size="sm" variant="outline" className="gap-1">
            <Link to="/my-orders"><Receipt className="h-3.5 w-3.5" /> My orders</Link>
          </Button>
          {catalogue.allowed && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setShareOpen(true)}>
              <Share2 className="h-3.5 w-3.5" /> Share price list
            </Button>
          )}
        </div>
      </div>
      <ShareShopLinkDialog open={shareOpen} onOpenChange={setShareOpen} />
      <ShopItemRequestDialog open={requestOpen} onOpenChange={setRequestOpen} categories={categories} />


      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search items…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="flex border rounded overflow-hidden">
          <Button size="icon" variant={viewMode === 'grid' ? 'secondary' : 'ghost'} aria-label="Compact grid view" title="Compact grid" onClick={() => setViewMode('grid')}><LayoutGrid className="h-4 w-4" /></Button>
          <Button size="icon" variant={viewMode === 'list' ? 'secondary' : 'ghost'} aria-label="List view" title="List view" onClick={() => setViewMode('list')}><List className="h-4 w-4" /></Button>
        </div>
        <Button size="sm" variant={categoryId === null ? 'default' : 'outline'} onClick={() => setCategoryId(null)}>All</Button>
        {categories.map(c => (
          <Button key={c.id} size="sm" variant={categoryId === c.id ? 'default' : 'outline'} onClick={() => setCategoryId(c.id)}>
            {c.name}
          </Button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div>
          {loading ? (
            <div className="py-16 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>
          ) : readError ? (
            <ReadFailure what="the shop" detail={readError} onRetry={() => { setLoading(true); load(); }} />
          ) : visible.length === 0 ? (
            <Card className="p-10 text-center text-sm text-muted-foreground space-y-3">
              <p>No items match.</p>
              {can('storefront', 'create') && (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => setRequestOpen(true)}>
                  <PackagePlus className="h-3.5 w-3.5" /> Can't find it? Request it
                </Button>
              )}
            </Card>
          ) : (
            <div className={viewMode === 'grid' ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-3" : "grid gap-2"}>
              {visible.map(p => {
                const variants = variantsByProduct[p.id] ?? [];
                const base = priceOf(p, null);
                return (
                  <Card key={p.id} className="p-3 space-y-2 min-w-0 overflow-hidden">
                    <ProductGallery name={p.name} images={p.images} variants={variants} />
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm break-words">{p.name}</div>
                        {p.description && <div className="text-xs text-muted-foreground line-clamp-2">{p.description}</div>}
                      </div>
                      <Badge variant="outline" className="capitalize shrink-0">{p.kind}</Badge>
                    </div>
                    {variants.length === 0 ? (
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold tabular-nums">{formatMoney(base.unit_price, 'USD')}</span>
                        <Button size="sm" className="gap-1" onClick={() => add(p, null)}>
                          <Plus className="h-3.5 w-3.5" /> Add
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {variants.map(v => {
                          const price = priceOf(p, v);
                          return (
                            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1">
                              <span className="text-xs break-words">{v.name}</span>
                              <span className="flex items-center gap-2 shrink-0">
                                <span className="text-xs font-semibold tabular-nums">{formatMoney(price.unit_price, 'USD')}</span>
                                <Button size="sm" variant="outline" className="h-7 gap-1" onClick={() => add(p, v)}>
                                  <Plus className="h-3 w-3" /> Add
                                </Button>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        <Card className="p-3 space-y-3 h-fit lg:sticky lg:top-4">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4" />
            <span className="font-medium text-sm">Basket</span>
            <Badge variant="secondary">{basket.length}</Badge>
          </div>
          {basket.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nothing added yet.</p>
          ) : (
            <div className="space-y-2">
              {basket.map(l => {
                const price = priceOf(l.product, l.variant);
                return (
                  <div key={l.key} className="space-y-1 border-b pb-2 last:border-0">
                    <div className="text-xs font-medium">
                      {l.product.name}{l.variant ? ` — ${l.variant.name}` : ''}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1">
                        <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => setQty(l.key, l.qty - 1)}>
                          <Minus className="h-3 w-3" />
                        </Button>
                        <Input
                          className="h-6 w-14 text-center"
                          type="number"
                          min={1}
                          value={l.qty}
                          onChange={e => setQty(l.key, Number(e.target.value))}
                        />
                        <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => setQty(l.key, l.qty + 1)}>
                          <Plus className="h-3 w-3" />
                        </Button>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-xs tabular-nums">
                          {formatMoney(l.qty * (price.unit_price + price.freight_per_unit), 'USD')}
                        </span>
                        <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => remove(l.key)}>
                          <Trash2 className="h-3 w-3 text-destructive" />
                        </Button>
                      </span>
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center justify-between pt-1 text-sm font-semibold">
                <span>Before tax</span>
                <span className="tabular-nums">{formatMoney(basketTotal, 'USD')}</span>
              </div>
              <div className="space-y-1">
                <Label htmlFor="shop-note" className="text-xs">Message for the team (optional)</Label>
                <Textarea id="shop-note" value={note} onChange={e => setNote(e.target.value)} rows={3} />
              </div>
              <Button className="w-full gap-1" disabled={sending} onClick={send}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}
                Send basket as estimate
              </Button>
              {orderError && <Notice tone="error">{orderError}</Notice>}
              <p className="text-[11px] text-muted-foreground">
                Final prices, tax and any agreed adjustment are confirmed on the invoice.
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
