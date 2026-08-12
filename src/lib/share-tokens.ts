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

/**
 * Regenerate the share token — mints a fresh UUID, clears any revoked flag,
 * leaves expiry untouched. Any old link stops working immediately.
 */
export async function regenerateShareToken(target: ShareTarget, id: string) {
  const newToken = (globalThis.crypto as Crypto).randomUUID();
  const { error } = await supabase
    .from(TABLE[target])
    .update({
      share_token: newToken,
      share_token_revoked_at: null,
    })
    .eq('id', id);
  if (error) throw error;
  return newToken;
}

export async function fetchShareTokenState(target: ShareTarget, id: string) {
  const { data, error } = await supabase
    .from(TABLE[target])
    .select('share_token, share_token_revoked_at, share_token_expires_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return {
    token: (data as any)?.share_token ?? null,
    revoked_at: (data as any)?.share_token_revoked_at ?? null,
    expires_at: (data as any)?.share_token_expires_at ?? null,
  };
}

/**
 * Set (or clear, with an empty pin) the viewer PIN on a plan/phase share link.
 * Patient companion links keep using `set_patient_portal_pin`.
 */
export async function setSharePin(target: Exclude<ShareTarget, 'patient'>, id: string, pin: string | null) {
  const { error } = await supabase.rpc('set_share_token_pin' as never, {
    _target: target,
    _id: id,
    _pin: pin ?? '',
  } as never);
  if (error) throw error;
}

export interface ShareViewRow {
  id: string;
  viewed_at: string;
  ip_hash: string | null;
  user_agent: string | null;
  referrer: string | null;
  token_type: string | null;
}

/** Fetch the last N view-log entries for the given share token. */
export async function fetchShareLinkViews(token: string, limit = 100): Promise<ShareViewRow[]> {
  if (!token) return [];
  const { data, error } = await supabase
    .from('share_link_views')
    .select('id, viewed_at, ip_hash, user_agent, referrer, token_type')
    .eq('token', token)
    .order('viewed_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data || []) as ShareViewRow[];
}
