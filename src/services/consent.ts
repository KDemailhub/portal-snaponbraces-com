import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';

export async function finalizeConsent(payload: Record<string, unknown>) {
  const { data, error } = await supabase.rpc('finalize_consent_signature', { _payload: payload as Json });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object' || !('id' in data) || typeof data.id !== 'string') {
    throw new Error('Signature was not saved');
  }
  return data.id;
}