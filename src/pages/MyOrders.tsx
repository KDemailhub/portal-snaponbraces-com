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
import { ExternalLink, Loader2, Search, ShoppingCart } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { formatMoney } from '@/lib/money';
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
        .select('id, invoice_number, display_id, status, amount_usd, currency_local, share_token, share_expires_at, created_at')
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
      <div className="relative max-w-sm">
        <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search by number…" value={q} onChange={e => setQ(e.target.value)} />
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
            return (
              <Card key={r.id} className="p-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">
                    {r.invoice_number || r.display_id || 'Estimate'}
                  </div>
                  <div className="text-xs text-muted-foreground">{formatDateTime(r.created_at)}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-semibold tabular-nums">{formatMoney(r.amount_usd ?? 0, r.currency_local || 'USD')}</span>
                  <Badge variant={STAGE_VARIANT[stage] ?? 'outline'} className="capitalize">{stage}</Badge>
                  {r.share_token && (
                    <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs">
                      <Link to={`/estimate/${r.share_token}`}>
                        <ExternalLink className="h-3 w-3" /> Open
                      </Link>
                    </Button>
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
