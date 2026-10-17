import { supabaseAdmin } from '@/integrations/supabase/client.server';

/** SQL is the single authority for companion credentials, including direct RPC callers. */
export async function requireCompanionAccess(token: string, pin?: string | null) {
  const { data, error } = await supabaseAdmin.rpc('companion_access', { _token: token, _pin: pin ?? undefined });
  const result = data as { error?: string; patient_id?: string } | null;
  if (error || !result) throw new Error('lookup_failed');
  if (result.error) throw new Error(result.error);
  if (!result.patient_id) throw new Error('not_found');
  return result.patient_id;
}

export async function requireCompanionBookingAccess(link: { scope: string; patient_id: string | null; parent_companion_token_hash: string | null }, pin?: string | number | null) {
  if (link.scope !== 'patient_companion') return;
  if (!link.patient_id || !link.parent_companion_token_hash) throw new Error('revoked');
  const { data, error } = await supabaseAdmin.rpc('companion_booking_access', {
    _patient_id: link.patient_id,
    _parent_hash: link.parent_companion_token_hash,
    _pin: pin == null ? undefined : String(pin),
  });
  const result = data as { error?: string; patient_id?: string } | null;
  if (error || !result) throw new Error('lookup_failed');
  if (result.error) throw new Error(result.error);
  if (!result.patient_id) throw new Error('revoked');
}