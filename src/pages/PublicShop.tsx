/**
 * PublicShop — the browse-by-link storefront for someone without a login.
 *
 * The link is addressed to one named recipient, may carry a PIN, and always
 * expires. Prices come back from the server; the basket is sent as an estimate
 * that the recipient can then approve or decline on its own page.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from '@/lib/router-compat';
import ProductGallery from '@/components/shop/ProductGallery';
import { catalogueMatches } from '@/lib/catalogue-search';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Minus, Plus, Search, ShoppingCart, Trash2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { formatMoney } from '@/lib/money';
import { resolveShopLink, placeShopLinkOrder } from '@/lib/shop-link.functions';
import SharePinPrompt from '@/components/share/SharePinPrompt';
import { Notice } from '@/components/ui/notice';

interface Cat { id: string; name: string }
interface Prod {
  id: string; category_id: string | null; name: string; description: string | null;
  base_price: number; freight_per_unit: number; images: string[] | null;
}
interface Variant {
  id: string; product_id: string; name: string;
  images?: string[]; description?: string | null; sku?: string | null; attributes?: Record<string, string>;
  price_override: number | null; freight_override: number | null;
}
interface BasketLine { key: string; product: Prod; variant: Variant | null; qty: number }

const DEAD_MESSAGE: Record<string, string> = {
  not_found: 'This shop link is not valid.',
  expired: 'This shop link has expired. Ask the sender for a new one.',
  revoked: 'This shop link has been withdrawn.',
  used_up: 'This shop link has already been used the maximum number of times.',
};

function unitPrice(p: Prod, v: Variant | null) {
  return {
    unit: Number(v?.price_override ?? p.base_price ?? 0) || 0,
    freight: Number(v?.freight_override ?? p.freight_per_unit ?? 0) || 0,
  };
}

export default function PublicShop() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [dead, setDead] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [recipient, setRecipient] = useState('');
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [cats, setCats] = useState<Cat[]>([]);
  const [prods, setProds] = useState<Prod[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ number: string | null; share_token: string } | null>(null);

  const load = useCallback(async (suppliedPin?: string | null) => {
    if (!token) return;
    setLoading(true);
    let payload: any;
    try {
      payload = await resolveShopLink({ data: { token, pin: suppliedPin ?? null } });
    } catch {
      setDead('not_found'); setLoading(false); return;
    }
    if (payload?.state === 'locked') {
      setLocked(true); setLoading(false);
      if (payload.bad_pin) toast.error('Incorrect PIN');
      return;
    }
    if (payload?.state !== 'ok') { setDead(payload?.state ?? 'not_found'); setLoading(false); return; }
    setLocked(false);
    setPin(suppliedPin ?? null);
    setRecipient(payload.recipient_name ?? '');
    setLinkNote(payload.note ?? null);
    setExpiresAt(payload.expires_at ?? null);
    setCats(payload.categories ?? []);
    setProds(payload.products ?? []);
    setVariants(payload.variants ?? []);
    setLoading(false);
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const variantsByProduct = useMemo(() => {
    const map: Record<string, Variant[]> = {};
    for (const v of variants) (map[v.product_id] ||= []).push(v);
    return map;
  }, [variants]);

  const visible = useMemo(() => {
    return prods.filter(p =>
      (!categoryId || p.category_id === categoryId)
      && catalogueMatches(p, variantsByProduct[p.id] ?? [], cats, q));
  }, [prods, variantsByProduct, cats, q, categoryId]);

  const totalBeforeTax = basket.reduce((sum, l) => {
    const { unit, freight } = unitPrice(l.product, l.variant);
    return sum + l.qty * (unit + freight);
  }, 0);

  function add(product: Prod, variant: Variant | null) {
    const key = `${product.id}:${variant?.id ?? '-'}`;
    setBasket(prev => prev.some(l => l.key === key)
      ? prev.map(l => (l.key === key ? { ...l, qty: Math.min(9999, l.qty + 1) } : l))
      : [...prev, { key, product, variant, qty: 1 }]);
  }
  function setQty(key: string, qty: number) {
    setBasket(prev => prev.map(l => (l.key === key ? { ...l, qty: Math.max(1, Math.min(9999, qty)) } : l)));
  }

  async function send() {
    if (basket.length === 0) return;
    setSending(true);
    setOrderError(null);
    try {
      const res: any = await placeShopLinkOrder({
        data: {
          token, pin,
          items: basket.map(l => ({ product_id: l.product.id, variant_id: l.variant?.id ?? null, qty: l.qty })),
          note: note.trim() || null,
        },
      });
      setPlaced({ number: res.estimate_number ?? null, share_token: res.share_token });
      setBasket([]); setNote('');
    } catch (e) {
      const msg = String((e as Error)?.message ?? '');
      setOrderError(
        DEAD_MESSAGE[msg]
        || (msg.startsWith('Shop seller') ? 'Ordering is unavailable until the sender completes the seller billing details. Please contact the sender.'
          : msg.includes('item_unavailable') ? 'One of the items is no longer available. Remove it and try again.'
          : 'Could not send your basket. Please try again.'),
      );
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  if (locked) {
    return <SharePinPrompt onSubmit={(p) => load(p)} message="Enter the PIN shared with you to view this price list." />;
  }
  if (dead) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6">
        <Card className="p-8 max-w-sm text-center space-y-2">
          <ShieldCheck className="h-6 w-6 mx-auto text-muted-foreground" />
          <p className="text-sm">{DEAD_MESSAGE[dead] ?? DEAD_MESSAGE.not_found}</p>
        </Card>
      </div>
    );
  }
  if (placed) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6">
        <Card className="p-8 max-w-md text-center space-y-3">
          <h1 className="text-lg font-semibold">Your request has been sent</h1>
          <p className="text-sm text-muted-foreground">
            Estimate {placed.number ?? ''} is ready for you to check, then approve or decline.
          </p>
          <Button asChild className="w-full"><a href={`/estimate/${placed.share_token}`}>Open the estimate</a></Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-3 sm:px-4 py-4 space-y-4">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold">Price list for {recipient}</h1>
          <p className="text-xs text-muted-foreground">
            Choose what you need and send it. You will then get an estimate to approve or decline.
            {expiresAt ? ` This link is valid until ${new Date(expiresAt).toLocaleDateString()}.` : ''}
          </p>
          {linkNote && <p className="text-xs">{linkNote}</p>}
        </header>

        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative max-w-sm flex-1 min-w-[180px]">
            <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search items…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <Button size="sm" variant={categoryId ? 'outline' : 'secondary'} onClick={() => setCategoryId(null)}>All</Button>
          {cats.map(c => (
            <Button key={c.id} size="sm" variant={categoryId === c.id ? 'secondary' : 'outline'} onClick={() => setCategoryId(c.id)}>
              {c.name}
            </Button>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="md:col-span-2 space-y-2">
            {visible.length === 0 ? (
              <Card className="p-10 text-center text-sm text-muted-foreground">Nothing matches your search.</Card>
            ) : visible.map(p => {
              const vs = variantsByProduct[p.id] ?? [];
              const { unit } = unitPrice(p, null);
              return (
                <Card key={p.id} className="p-3 space-y-2 min-w-0 overflow-hidden">
                  <ProductGallery name={p.name} images={p.images} variants={vs} />
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-sm">{p.name}</div>
                      {p.description && <div className="text-xs text-muted-foreground line-clamp-2">{p.description}</div>}
                    </div>
                    {vs.length === 0 && (
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm tabular-nums">{formatMoney(unit, 'USD')}</span>
                        <Button size="sm" className="h-7" onClick={() => add(p, null)}>Add</Button>
                      </div>
                    )}
                  </div>
                  {vs.length > 0 && (
                    <div className="space-y-1">
                      {vs.map(v => (
                        <div key={v.id} className="flex items-center justify-between gap-2 text-xs border-t pt-1">
                          <span className="truncate">{v.name}</span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="tabular-nums">{formatMoney(unitPrice(p, v).unit, 'USD')}</span>
                            <Button size="sm" variant="outline" className="h-7" onClick={() => add(p, v)}>Add</Button>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          <Card className="p-3 space-y-3 h-fit md:sticky md:top-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ShoppingCart className="h-4 w-4" /> Your basket
              {basket.length > 0 && <Badge variant="secondary">{basket.length}</Badge>}
            </div>
            {basket.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing added yet.</p>
            ) : (
              <div className="space-y-2">
                {basket.map(l => (
                  <div key={l.key} className="text-xs space-y-1 border-b pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{l.variant ? `${l.product.name} — ${l.variant.name}` : l.product.name}</span>
                      <Button size="icon" variant="ghost" className="h-6 w-6"
                        onClick={() => setBasket(prev => prev.filter(x => x.key !== l.key))}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => setQty(l.key, l.qty - 1)}>
                        <Minus className="h-3 w-3" />
                      </Button>
                      <Input className="h-6 w-14 text-center" value={l.qty}
                        onChange={e => setQty(l.key, Number(e.target.value.replace(/\D/g, '')) || 1)} />
                      <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => setQty(l.key, l.qty + 1)}>
                        <Plus className="h-3 w-3" />
                      </Button>
                      <span className="ml-auto tabular-nums">
                        {formatMoney(l.qty * (unitPrice(l.product, l.variant).unit + unitPrice(l.product, l.variant).freight), 'USD')}
                      </span>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between text-sm font-medium">
                  <span>Before tax</span><span className="tabular-nums">{formatMoney(totalBeforeTax, 'USD')}</span>
                </div>
                <Textarea rows={2} placeholder="Anything we should know? (optional)" value={note}
                  onChange={e => setNote(e.target.value)} />
                <Button className="w-full" disabled={sending} onClick={send}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send basket'}
                </Button>
                {orderError && <Notice tone="error">{orderError}</Notice>}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
