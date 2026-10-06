/** The shopper's own item requests and what happened to each. Read-only. */
import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loader2, PackagePlus } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { formatDateTime } from '@/lib/utils';
import { formatMoney } from '@/lib/money';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

export interface ItemRequestRow {
  id: string; batch_id: string; requested_by: string; org_id: string | null;
  item_name: string; suggested_category_id: string | null; suggested_category_name: string | null;
  description: string | null; quantity: number; expected_price: number | null; currency: string;
  reference_urls: string[]; images: string[]; note: string | null;
  status: 'pending' | 'approved' | 'rejected'; admin_notes: string | null;
  approved_product_id: string | null; reviewed_at: string | null; created_at: string;
}

export const STATUS_LABEL: Record<ItemRequestRow['status'], string> = { pending: 'Waiting for review', approved: 'Approved — in the Shop', rejected: 'Declined' };
export const STATUS_VARIANT: Record<ItemRequestRow['status'], 'secondary' | 'default' | 'destructive'> = { pending: 'secondary', approved: 'default', rejected: 'destructive' };

export default function MyItemRequests() {
  const { user } = useAuth();
  const [rows, setRows] = useState<ItemRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.id) return;
    const { data, error } = await (supabase as any).from('shop_item_requests')
      .select('*').eq('requested_by', user.id).order('created_at', { ascending: false }).limit(200);
    if (error) setErr(readErrorMessage(error)); else { setRows(data ?? []); setErr(null); }
    setLoading(false);
  }, [user?.id]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="py-16 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (err) return <ReadFailure what="your item requests" detail={err} onRetry={() => { setLoading(true); void load(); }} />;
  if (rows.length === 0) {
    return (
      <Card className="p-10 text-center text-sm text-muted-foreground space-y-3">
        <p>You haven't requested any items yet.</p>
        <Button asChild size="sm" variant="outline" className="gap-1"><Link to="/shop"><PackagePlus className="h-3.5 w-3.5" /> Go to the Shop</Link></Button>
      </Card>
    );
  }
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <Card key={r.id} className="p-3 space-y-1">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <div className="font-medium text-sm break-words">{r.item_name}</div>
              <div className="text-xs text-muted-foreground">
                {formatDateTime(r.created_at)} · Qty {r.quantity}
                {r.expected_price != null ? ` · Expected ${formatMoney(r.expected_price, r.currency)} each` : ''}
              </div>
            </div>
            <Badge variant={STATUS_VARIANT[r.status]}>{STATUS_LABEL[r.status]}</Badge>
          </div>
          {r.status === 'rejected' && r.admin_notes && <p className="text-xs">Reason: {r.admin_notes}</p>}
          {r.status === 'approved' && (
            <Button asChild size="sm" variant="outline" className="h-7 text-xs"><Link to="/shop">Order it in the Shop</Link></Button>
          )}
        </Card>
      ))}
    </div>
  );
}
