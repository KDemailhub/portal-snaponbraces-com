/**
 * Vendor orders service — outsourced production tracking.
 * Lifecycle: ready_to_send → email_sent → acknowledged → in_production
 *           → shipped_by_vendor → received (snaps lot back to internal pipeline)
 *
 * HONESTY: 'ready_to_send' = order logged, nothing dispatched (external
 * email is not wired yet). 'email_sent' is set manually by staff AFTER they
 * actually contact the vendor — never by the create path.
 */
import { supabase } from '@/integrations/supabase/client';

export type VendorOrderStatus =
  | 'pending_email' | 'ready_to_send' | 'email_sent' | 'acknowledged' | 'in_production'
  | 'shipped_by_vendor' | 'received' | 'cancelled';

export interface VendorOrder {
  id: string;
  lot_kind: 'aligner_lot' | 'device_lot';
  lot_id: string;
  patient_id: string;
  production_job_id: string | null;
  vendor_entity_id: string | null;
  vendor_name: string;
  vendor_email: string | null;
  status: VendorOrderStatus;
  tracking_number: string | null;
  tracking_url: string | null;
  carrier: string | null;
  ack_received_at: string | null;
  expected_arrival_date: string | null;
  received_at: string | null;
  manual_status_notes: string | null;
  created_at: string;
}

export async function listForLot(lot_kind: 'aligner_lot' | 'device_lot', lot_id: string) {
  const { data, error } = await supabase
    .from('vendor_orders' as never)
    .select('*')
    .eq('lot_kind', lot_kind)
    .eq('lot_id', lot_id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as VendorOrder[];
}

export async function listForPatient(patient_id: string) {
  const { data, error } = await supabase
    .from('vendor_orders' as never)
    .select('*')
    .eq('patient_id', patient_id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as VendorOrder[];
}

export async function updateStatus(
  id: string,
  status: VendorOrderStatus,
  patch?: Partial<Pick<VendorOrder, 'tracking_number' | 'tracking_url' | 'carrier' | 'expected_arrival_date' | 'manual_status_notes'>>
) {
  const { error } = await supabase
    .from('vendor_orders' as never)
    .update({ status, ...(patch ?? {}) } as never)
    .eq('id', id);
  if (error) throw error;
}

export async function markReceived(id: string, notes?: string) {
  const { error } = await supabase.rpc('mark_vendor_received' as never, {
    _vendor_order_id: id, _notes: notes ?? null,
  } as never);
  if (error) throw error;
}

export const VENDOR_STATUS_LABEL: Record<VendorOrderStatus, string> = {
  pending_email: 'Pending email',
  ready_to_send: 'Ready to send',
  email_sent: 'Email sent (confirmed)',
  acknowledged: 'Vendor acknowledged',
  in_production: 'In production',
  shipped_by_vendor: 'Shipped by vendor',
  received: 'Received in-house',
  cancelled: 'Cancelled',
};
