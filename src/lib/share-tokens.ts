import { supabase } from '@/integrations/supabase/client';

export type ShareTarget = 'patient' | 'phase' | 'plan';

const TABLE: Record<ShareTarget, 'patients' | 'phases' | 'treatment_plans'> = {
  patient: 'patients',
  phase: 'phases',
  plan: 'treatment_plans',
};

export async function revokeShareToken(target: ShareTarget, id: string) {
  const { error } = await supabase
    .from(TABLE[target])
    .update({ share_token_revoked_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

export async function setShareTokenExpiry(target: ShareTarget, id: string, days: number | null) {
  const expiresAt = days === null ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await supabase
    .from(TABLE[target])
    .update({
      share_token_expires_at: expiresAt,
      share_token_revoked_at: null,
    })
    .eq('id', id);
  if (error) throw error;
}
