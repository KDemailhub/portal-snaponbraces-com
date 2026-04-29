/**
 * Aligner-lot service — closed-loop production/dispatch/handover.
 * One lot = one shipment-able batch of stages within a treatment.
 */
import { supabase } from '@/integrations/supabase/client';

export type LotStatus =
  | 'planned' | 'awaiting_approval' | 'approved' | 'in_production'
  | 'ready_dispatch' | 'shipped' | 'delivered' | 'acknowledged'
  | 'handed_over' | 'completed' | 'cancelled';

export interface AlignerLot {
  id: string;
  treatment_id: string;
  patient_id: string;
  device_type: string;
  lot_number: number;
  from_aligner: number;
  to_aligner: number;
  arch: 'upper' | 'lower' | 'both';
  status: LotStatus;
  production_job_id: string | null;
  shipment_id: string | null;
  external_vendor_name: string | null;
  external_vendor_email: string | null;
  approval_required: boolean;
  approved_at: string | null;
  approved_by: string | null;
  eta_ship_date: string | null;
  eta_delivery_date: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  acknowledged_at: string | null;
  handed_over_at: string | null;
  notes: string | null;
  created_at: string;
}

export async function listLots(treatment_id: string): Promise<AlignerLot[]> {
  const { data, error } = await supabase
    .from('aligner_lots' as never)
    .select('*')
    .eq('treatment_id', treatment_id)
    .order('lot_number', { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as AlignerLot[];
}

export async function listLotsForPatient(patient_id: string): Promise<AlignerLot[]> {
  const { data, error } = await supabase
    .from('aligner_lots' as never)
    .select('*')
    .eq('patient_id', patient_id)
    .order('lot_number', { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as AlignerLot[];
}

export async function approveLotProduction(opts: {
  lot_id: string;
  vendor_name?: string;
  vendor_email?: string;
  vendor_message?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('approve_lot_production' as never, {
    _lot_id: opts.lot_id,
    _vendor_name: opts.vendor_name ?? null,
    _vendor_email: opts.vendor_email ?? null,
    _vendor_message: opts.vendor_message ?? null,
  } as never);
  if (error) throw error;
  return data as unknown as string;
}

export async function acknowledgeLot(lot_id: string, notes?: string) {
  const { error } = await supabase.rpc('acknowledge_lot_receipt' as never, {
    _lot_id: lot_id, _notes: notes ?? null,
  } as never);
  if (error) throw error;
}

export async function handoverLot(lot_id: string, notes?: string) {
  const { error } = await supabase.rpc('handover_lot' as never, {
    _lot_id: lot_id, _notes: notes ?? null,
  } as never);
  if (error) throw error;
}

export async function planLots(treatment_id: string, batch_size = 7): Promise<number> {
  const { data, error } = await supabase.rpc('plan_aligner_lots' as never, {
    _treatment_id: treatment_id, _batch_size: batch_size,
  } as never);
  if (error) throw error;
  return (data as unknown as number) ?? 0;
}

export const LOT_STATUS_LABEL: Record<LotStatus, string> = {
  planned: 'Planned',
  awaiting_approval: 'Awaiting approval',
  approved: 'Approved',
  in_production: 'In production',
  ready_dispatch: 'Ready to ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  acknowledged: 'Acknowledged',
  handed_over: 'Handed over',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
