/**
 * MyOrders — the shopper's own register of estimates.
 *
 * Read-only. Lists estimates raised for the signed-in person (they are the
 * named client / `primary_user_id`), so a basket sent from the Shop can be
 * found again later and opened on its own approve-or-decline page. Nothing
 * here prices, edits or deletes anything — the internal Estimates register
 * still owns that.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { ExternalLink, Loader2, PackageCheck, Search, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { formatMoney } from '@/lib/money';
import { orderDisplayAmount } from '@/lib/order-money';
import { formatDateTime } from '@/lib/utils';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';
import { estimateStage } from '@/services/estimates';
import { LoadMoreBar } from '@/components/ui/load-more';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import MyItemRequests from '@/components/shop/MyItemRequests';
import { useSearchParams } from '@/lib/router-compat';


interface Row {
  id: string;
  invoice_number: string | null;
  display_id: string | null;
  status: string;
  amount_usd: number | null;
  currency_local: string | null;
  exchange_rate: number | null;

  share_token: string | null;
  share_expires_at: string | null;
  created_at: string;
}

const STAGE_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  draft: 'outline',
  sent: 'secondary',
  approved: 'default',
  rejected: 'destructive',
  expired: 'outline',
};

export default function MyOrders() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'requests' ? 'requests' : 'orders';
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(200);


  const load = useCallback(async () => {
    if (!user?.id) return;
    try {
      const { data, error } = await supabase
        .from('invoices')
        .select('id, invoice_number, display_id, status, amount_usd, currency_local, exchange_rate, share_token, share_expires_at, created_at')
        .eq('type', 'estimate')
        .eq('is_deleted', false)
        .eq('primary_user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      setRows((data || []) as Row[]);
      setReadError(null);
    } catch (e) {
      setReadError(readErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [user?.id, limit]);

  useEffect(() => { load(); }, [load]);

  // Delivered orders are credited to the shopper's clinic stockroom once, on the server.
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [room, setRoom] = useState<string>('');
  const [received, setReceived] = useState<Set<string>>(new Set());
  const [receiving, setReceiving] = useState<string | null>(null);
  useEffect(() => {
    if (!user?.id) return;
    void (async () => {
      const [mine, rec] = await Promise.all([
        supabase.rpc('my_org_ids' as never),
        supabase.from('shop_order_receipts').select('estimate_id').limit(1000),
      ]);
      const ids = ((mine.data as unknown as string[]) ?? []).filter(Boolean);
      const { data: named } = ids.length
        ? await supabase.from('organisations').select('id, name').in('id', ids).limit(100)
        : { data: [] };
      const list = ids.map((id) => ({ id, name: (named ?? []).find((o) => o.id === id)?.name ?? 'Your clinic' }));
      setOrgs(list);
      setRoom((r) => r || (list.length === 1 ? list[0].id : ''));
      setReceived(new Set(((rec.data ?? []) as { estimate_id: string }[]).map((x) => x.estimate_id)));
    })();
  }, [user?.id]);

  const receive = async (id: string) => {
    if (!room) { toast.error('Choose which clinic stock receives this order.'); return; }
    const roomName = orgs.find((o) => o.id === room)?.name ?? 'your clinic';
    if (!window.confirm(`Confirm this order has arrived? Its items will be added to ${roomName} stock.`)) return;
    setReceiving(id);
    const { data, error } = await supabase.rpc('receive_shop_order', { _estimate: id, _org: room });
    setReceiving(null);
    if (error) {
      const m = error.message;
      toast.error(m.includes('already_received') ? 'This order was already added to stock.'
        : m.includes('no_stockroom_access') ? 'You do not have permission to add stock for your clinic.'
        : 'Could not add this order to stock. Please try again.');
      if (m.includes('already_received')) setReceived((s) => new Set(s).add(id));
      return;
    }
    setReceived((s) => new Set(s).add(id));
    toast.success(data ? `${data} item${data === 1 ? '' : 's'} added to your clinic stock` : 'Marked received — none of these items are tracked as stock.');
  };

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter(r =>
      [r.invoice_number, r.display_id].filter(Boolean).some(v => String(v).toLowerCase().includes(s))
    );
  }, [rows, q]);

  return (
    <div className="container mx-auto px-3 sm:px-4 py-4 space-y-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold">My orders</h1>
          <p className="text-xs text-muted-foreground">
            Estimates raised for you, and items you asked us to add to the Shop.
          </p>
        </div>
        <Button asChild size="sm" variant="outline" className="gap-1">
          <Link to="/shop"><ShoppingCart className="h-3.5 w-3.5" /> Back to Shop</Link>
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(v) => setParams(v === 'requests' ? { tab: 'requests' } : {}, { replace: true })}>
        <TabsList>
          <TabsTrigger value="orders">Orders</TabsTrigger>
          <TabsTrigger value="requests">Item requests</TabsTrigger>
        </TabsList>
        <TabsContent value="requests"><MyItemRequests /></TabsContent>
        <TabsContent value="orders" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-sm flex-1 min-w-[200px]">
          <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search by number…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        {orgs.length > 1 && (
          <select aria-label="Clinic stock that receives deliveries" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Receive into which clinic?</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        )}
      </div>

      {loading ? (
        <div className="py-16 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : readError ? (
        <ReadFailure what="your orders" detail={readError} onRetry={() => { setLoading(true); load(); }} />
      ) : filtered.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          {rows.length === 0 ? 'You have no orders yet. Send a basket from the Shop to start one.' : 'No orders match.'}
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map(r => {
            const stage = estimateStage(r as never);
            const money = orderDisplayAmount(r.amount_usd, r.currency_local, r.exchange_rate);
            return (
              <Card key={r.id} className="p-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">
                    {r.invoice_number || r.display_id || 'Estimate'}
                  </div>
                  <div className="text-xs text-muted-foreground">{formatDateTime(r.created_at)}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-semibold tabular-nums">{formatMoney(money.amount, money.currency)}</span>
                  <Badge variant={STAGE_VARIANT[stage] ?? 'outline'} className="capitalize">{stage}</Badge>
                  {r.share_token && (
                    <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs">
                      <Link to={`/estimate/${r.share_token}`}>
                        <ExternalLink className="h-3 w-3" /> Open
                      </Link>
                    </Button>
                  )}
                  {r.status === 'approved' && orgs.length > 0 && (
                    received.has(r.id) ? (
                      <Badge variant="secondary">Added to stock</Badge>
                    ) : (
                      <Button size="sm" className="h-7 gap-1 text-xs" disabled={receiving === r.id} onClick={() => receive(r.id)}>
                        {receiving === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <PackageCheck className="h-3 w-3" />} Received
                      </Button>
                    )
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {!loading && !readError && rows.length > 0 && (
        <LoadMoreBar loaded={rows.length} limit={limit} onMore={() => setLimit(l => l + 200)} label="orders" loading={loading} />
      )}
        </TabsContent>
      </Tabs>

    </div>
  );
}
