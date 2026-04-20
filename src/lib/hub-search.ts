/**
 * Typed wrapper over the `hub_search` Postgres RPC.
 * Single round-trip cross-app live search. RLS is applied server-side
 * (SECURITY INVOKER), so each user only sees what they're allowed to see.
 */
import { supabase } from '@/integrations/supabase/client';

export interface HubPatientHit {
  id: string;
  patient_name: string;
  patient_id_label: string | null;
  contact_phone: string | null;
  clinic_name: string | null;
  doctor_name: string | null;
}
export interface HubInvoiceHit {
  id: string;
  invoice_number: string | null;
  display_id: string | null;
  patient_name: string;
  patient_id: string | null;
  amount_usd: number;
  status: string;
  balance_due: number | null;
}
export interface HubCaseHit {
  id: string;
  display_id: string | null;
  patient_name: string;
  request_type: string;
  status: string;
}
export interface HubNoteHit {
  id: string;
  patient_id: string;
  patient_name: string;
  note_type: string | null;
  created_at: string;
}
export interface HubAlignerHit {
  id: string;
  patient_id: string;
  patient_name: string;
  arch: string;
  current_aligner_number: number;
  total_aligners: number;
  status: string;
}

export interface HubSearchResult {
  patients: HubPatientHit[];
  invoices: HubInvoiceHit[];
  cases: HubCaseHit[];
  notes: HubNoteHit[];
  aligners: HubAlignerHit[];
}

const EMPTY: HubSearchResult = { patients: [], invoices: [], cases: [], notes: [], aligners: [] };

export async function hubSearch(query: string, limit = 5): Promise<HubSearchResult> {
  const q = (query ?? '').trim();
  if (q.length < 2) return EMPTY;
  const { data, error } = await supabase.rpc('hub_search' as never, { _q: q, _limit: limit } as never);
  if (error || !data) return EMPTY;
  return data as unknown as HubSearchResult;
}

export function totalHits(r: HubSearchResult): number {
  return r.patients.length + r.invoices.length + r.cases.length + r.notes.length + r.aligners.length;
}
