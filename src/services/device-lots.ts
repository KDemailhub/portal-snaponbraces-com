/**
 * Generic device-lot service. Aligner-specific helpers stay in aligner-lots.ts.
 * Drives the unified <LotsTracker> via v_all_lots view.
 */
import { supabase } from '@/integrations/supabase/client';

export type DeviceLotStatus =
  | 'planned' | 'awaiting_approval' | 'approved' | 'in_production'
  | 'ready_dispatch' | 'shipped' | 'delivered' | 'acknowledged'
  | 'handed_over' | 'completed' | 'cancelled';

export interface DeviceLot {
  id: string;
  patient_id: string;
  case_request_id: string | null;
  production_job_id: string | null;
  shipment_id: string | null;
  device_type: string;
  device_subtype: string | null;
  quantity: number;
  arch: 'upper' | 'lower' | 'both' | 'n/a' | null;
  status: DeviceLotStatus;
  approval_required: boolean;
  approved_at: string | null;
  eta_ship_date: string | null;
  eta_delivery_date: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  acknowledged_at: string | null;
  handed_over_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface UnifiedLot {
  id: string;
  kind: 'aligner_lot' | 'device_lot';
  patient_id: string;
  production_job_id: string | null;
  shipment_id: string | null;
  device_type: string;
  device_subtype: string | null;
  quantity: number;
  arch: string | null;
  status: DeviceLotStatus;
  approval_required: boolean;
  approved_at: string | null;
  eta_ship_date: string | null;
  eta_delivery_date: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  acknowledged_at: string | null;
  handed_over_at: string | null;
  notes: string | null;
  created_at: string;
}

export async function listAllLotsForPatient(patient_id: string): Promise<UnifiedLot[]> {
  const { data, error } = await supabase
    .from('v_all_lots' as never)
    .select('*')
    .eq('patient_id', patient_id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as UnifiedLot[];
}

export async function listDeviceLots(patient_id: string): Promise<DeviceLot[]> {
  const { data, error } = await supabase
    .from('device_lots' as never)
    .select('*')
    .eq('patient_id', patient_id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as DeviceLot[];
}

export async function createDeviceLot(opts: {
  patient_id: string;
  device_type: string;
  device_subtype?: string;
  quantity?: number;
  arch?: 'upper' | 'lower' | 'both' | 'n/a';
  case_request_id?: string;
  approval_required?: boolean;
  notes?: string;
}): Promise<DeviceLot> {
  const { data, error } = await supabase
    .from('device_lots' as never)
    .insert({
      patient_id: opts.patient_id,
      device_type: opts.device_type,
      device_subtype: opts.device_subtype ?? null,
      quantity: opts.quantity ?? 1,
      arch: opts.arch ?? 'n/a',
      case_request_id: opts.case_request_id ?? null,
      approval_required: opts.approval_required ?? false,
      notes: opts.notes ?? null,
      status: opts.approval_required ? 'awaiting_approval' : 'planned',
    } as never)
    .select('*')
    .single();
  if (error) throw error;
  return data as unknown as DeviceLot;
}

export async function approveDeviceLotProduction(opts: {
  lot_id: string;
  vendor_name?: string;
  vendor_email?: string;
  vendor_message?: string;
  vendor_entity_id?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('approve_device_lot_production' as never, {
    _lot_id: opts.lot_id,
    _vendor_name: opts.vendor_name ?? null,
    _vendor_email: opts.vendor_email ?? null,
    _vendor_message: opts.vendor_message ?? null,
    _vendor_entity_id: opts.vendor_entity_id ?? null,
  } as never);
  if (error) throw error;
  return data as unknown as string;
}

export async function requestProductionFromReport(opts: {
  patient_id: string;
  plan_id?: string;
  device_type?: string;
  notes?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('request_production_from_report' as never, {
    _patient_id: opts.patient_id,
    _plan_id: opts.plan_id ?? null,
    _device_type: opts.device_type ?? 'crown',
    _notes: opts.notes ?? null,
  } as never);
  if (error) throw error;
  return data as unknown as string;
}
