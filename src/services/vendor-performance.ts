/**
 * Vendor performance — reads aggregated metrics from v_vendor_performance.
 * RLS via security_invoker on vendor_orders; surface only to roles
 * with finance.view.vendor_cost permission.
 */
import { supabase } from '@/integrations/supabase/client';

export interface VendorPerformance {
  vendor_entity_id: string | null;
  vendor_name: string;
  total_orders: number;
  received_orders: number;
  cancelled_orders: number;
  acknowledged_orders: number;
  avg_ack_hours: number | null;
  on_time_pct: number | null;
  total_spend: number;
  last_order_at: string | null;
}

export async function listVendorPerformance(): Promise<VendorPerformance[]> {
  const { data, error } = await supabase
    .from('v_vendor_performance' as never)
    .select('*')
    .order('total_orders', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as VendorPerformance[];
}

export async function bulkUpdateLotStatus(
  lot_ids: string[],
  status: 'approved' | 'cancelled' | 'planned' | 'awaiting_approval',
  reason?: string,
): Promise<number> {
  const { data, error } = await supabase.rpc('bulk_update_device_lot_status' as never, {
    p_lot_ids: lot_ids,
    p_status: status,
    p_reason: reason ?? null,
  } as never);
  if (error) throw error;
  return (data as unknown as number) ?? 0;
}
