import { supabase } from '@/integrations/supabase/client';

const seen = new Set<string>();
const PREFETCH_TTL = 30_000; // 30s

function key(scope: string, id: string) { return `${scope}:${id}`; }

/**
 * Lightweight prefetch — fires once per id within TTL window.
 * Result is discarded; HTTP cache + Supabase response cache make subsequent
 * real fetches faster. No state coupling required.
 */
export function prefetchPatient(id: string) {
  if (!id) return;
  const k = key('patient', id);
  if (seen.has(k)) return;
  seen.add(k);
  setTimeout(() => seen.delete(k), PREFETCH_TTL);

  // Fire-and-forget; ignore errors
  Promise.allSettled([
    supabase.from('patients').select('*').eq('id', id).maybeSingle(),
    supabase.from('phases').select('id, patient_id, phase_name, phase_order').eq('patient_id', id).order('phase_order'),
  ]).catch(() => { /* swallow */ });
}

export function prefetchInvoice(id: string) {
  if (!id) return;
  const k = key('invoice', id);
  if (seen.has(k)) return;
  seen.add(k);
  setTimeout(() => seen.delete(k), PREFETCH_TTL);
  supabase.from('invoices').select('*').eq('id', id).maybeSingle().then(() => {});
}
