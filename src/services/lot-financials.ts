/**
 * Lot financials — read aggregated cost / shipping / revenue / margin from
 * v_lot_financials and call billable RPCs. RLS on the view enforces access.
 */
import { supabase } from '@/integrations/supabase/client';

export interface LotFinancials {
  lot_id: string;
  lot_kind: string;
  patient_id: string;
  device_type: string;
  lot_status: string;
  vendor_cost_total: number;
  shipping_cost_total: number;
  invoice_revenue_total: number;
  margin: number;
}

export async function getLotFinancials(lot_id: string): Promise<LotFinancials | null> {
  const { data, error } = await supabase
    .from('v_lot_financials' as never)
    .select('*')
    .eq('lot_id', lot_id)
    .maybeSingle();
  if (error) throw error;
  return (data as unknown as LotFinancials) ?? null;
}

export async function listLotFinancialsForPatient(patient_id: string): Promise<LotFinancials[]> {
  const { data, error } = await supabase
    .from('v_lot_financials' as never)
    .select('*')
    .eq('patient_id', patient_id);
  if (error) throw error;
  return (data ?? []) as unknown as LotFinancials[];
}

export async function setVendorOrderCost(
  vendor_order_id: string,
  cost_amount: number,
  cost_currency = 'INR',
  is_billable = false,
  client_visible = false,
) {
  const { error } = await supabase
    .from('vendor_orders' as never)
    .update({ cost_amount, cost_currency, is_billable, client_visible } as never)
    .eq('id', vendor_order_id);
  if (error) throw error;
}

export async function linkVendorOrderToInvoice(
  vendor_order_id: string,
  invoice_id: string,
  unit_price?: number,
) {
  const { data, error } = await supabase.rpc('link_vendor_order_to_invoice' as never, {
    p_vendor_order_id: vendor_order_id,
    p_invoice_id: invoice_id,
    p_unit_price: unit_price ?? null,
  } as never);
  if (error) throw error;
  return data as { success: boolean; invoice_id: string; amount: number };
}

export async function cancelVendorOrder(vendor_order_id: string, reason?: string) {
  const { error } = await supabase.rpc('cancel_vendor_order' as never, {
    p_vendor_order_id: vendor_order_id,
    p_reason: reason ?? null,
  } as never);
  if (error) throw error;
}

export async function supersedeDeviceLot(lot_id: string, reason?: string) {
  const { data, error } = await supabase.rpc('supersede_device_lot' as never, {
    p_lot_id: lot_id,
    p_reason: reason ?? null,
  } as never);
  if (error) throw error;
  return data as string; // new lot id
}

export async function listPatientInvoices(patient_id: string) {
  const { data, error } = await supabase
    .from('invoices')
    .select('id, invoice_number, display_id, amount_usd, balance_due, status, is_locked, created_at')
    .eq('patient_id', patient_id)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}
