/**
 * Vendor performance dashboard — surfaces v_vendor_performance to staff
 * with finance.view.vendor_cost. Mobile-first: cards on small screens,
 * table on md+.
 */
import { useEffect, useState } from 'react';
import Header from '@/components/Header';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ShieldAlert, Truck, TrendingUp, Clock, Wallet } from 'lucide-react';
import { format } from 'date-fns';
import { Navigate } from '@/lib/router-compat';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { listVendorPerformance, type VendorPerformance } from '@/services/vendor-performance';

const fmtINR = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n || 0);

export default function VendorPerformancePage() {
  const { isAdmin } = useRole();
  const { can, loading: permLoading } = usePermissions();
  const allowed = isAdmin || can('finance', 'view', 'vendor_cost');
  const [rows, setRows] = useState<VendorPerformance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    listVendorPerformance()
      .then(setRows)
      .catch((e) => setError(e?.message ?? 'Failed to load'))
      .finally(() => setLoading(false));
  }, [allowed]);

  if (permLoading) return null;
  if (!allowed) return <Navigate to="/analytics" replace />;

  return (
    <div className="min-h-screen bg-background">
      <Header title="Vendor performance" />
      <main className="container mx-auto px-3 sm:px-4 py-4 sm:py-6 max-w-6xl space-y-4">
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="p-3 flex items-start gap-2 text-xs sm:text-sm">
            <ShieldAlert className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium">Sensitive data</div>
              <div className="text-muted-foreground">
                Vendor names, costs and margins are visible only to staff with finance &amp; vendor permissions. Do not screenshot or share with clients.
              </div>
            </div>
          </CardContent>
        </Card>

        {loading && <div className="text-sm text-muted-foreground">Loading vendors…</div>}
        {error && <div className="text-sm text-destructive">{error}</div>}
        {!loading && rows.length === 0 && !error && (
          <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
            No vendor orders yet.
          </CardContent></Card>
        )}

        {/* Mobile cards */}
        <div className="grid gap-3 md:hidden">
          {rows.map((r, i) => (
            <Card key={(r.vendor_entity_id ?? r.vendor_name) + i}>
              <CardContent className="p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Truck className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="font-medium text-sm truncate">{r.vendor_name}</div>
                  </div>
                  <Badge variant="outline" className="text-[10px]">{r.total_orders} orders</Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <Stat icon={<TrendingUp className="h-3 w-3" />} label="On-time" value={r.on_time_pct == null ? '—' : `${r.on_time_pct}%`} />
                  <Stat icon={<Clock className="h-3 w-3" />} label="Avg ack" value={r.avg_ack_hours == null ? '—' : `${r.avg_ack_hours}h`} />
                  <Stat icon={<Wallet className="h-3 w-3" />} label="Spend" value={fmtINR(r.total_spend)} />
                  <Stat label="Received" value={`${r.received_orders}/${r.total_orders}`} />
                </div>
                {r.last_order_at && (
                  <div className="text-[10px] text-muted-foreground">
                    Last order {format(new Date(r.last_order_at), 'dd/MM/yyyy')}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Desktop table */}
        <Card className="hidden md:block">
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs">
                <tr className="text-left">
                  <th className="p-3">Vendor</th>
                  <th className="p-3 text-right">Orders</th>
                  <th className="p-3 text-right">Received</th>
                  <th className="p-3 text-right">Cancelled</th>
                  <th className="p-3 text-right">On-time %</th>
                  <th className="p-3 text-right">Avg ack (h)</th>
                  <th className="p-3 text-right">Total spend</th>
                  <th className="p-3 text-right">Last order</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={(r.vendor_entity_id ?? r.vendor_name) + i} className="border-t hover:bg-muted/20">
                    <td className="p-3 font-medium">{r.vendor_name}</td>
                    <td className="p-3 text-right">{r.total_orders}</td>
                    <td className="p-3 text-right">{r.received_orders}</td>
                    <td className="p-3 text-right">{r.cancelled_orders}</td>
                    <td className="p-3 text-right">
                      {r.on_time_pct == null ? '—' : (
                        <span className={r.on_time_pct >= 90 ? 'text-emerald-600' : r.on_time_pct >= 70 ? 'text-amber-600' : 'text-destructive'}>
                          {r.on_time_pct}%
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right">{r.avg_ack_hours ?? '—'}</td>
                    <td className="p-3 text-right font-mono">{fmtINR(r.total_spend)}</td>
                    <td className="p-3 text-right text-xs text-muted-foreground">
                      {r.last_order_at ? format(new Date(r.last_order_at), 'dd/MM/yyyy') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

function Stat({ icon, label, value }: { icon?: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded border bg-muted/30 px-2 py-1.5">
      {icon}
      <div className="min-w-0">
        <div className="text-[9px] uppercase text-muted-foreground">{label}</div>
        <div className="font-medium truncate">{value}</div>
      </div>
    </div>
  );
}
