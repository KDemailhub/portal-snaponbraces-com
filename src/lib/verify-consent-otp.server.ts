/** verify-consent-otp — validates a 6-digit OTP for Tier-1 e-signature. */
import { supabaseAdmin } from '@/integrations/supabase/client.server';

export interface VerifyConsentOtpInput { otpId: string; code: string; }

export function validateVerifyConsentOtp(data: unknown): VerifyConsentOtpInput {
  const d = (data ?? {}) as Partial<VerifyConsentOtpInput>;
  if (!d.otpId || !d.code) throw new Error('missing_fields');
  return { otpId: d.otpId, code: d.code };
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleVerifyConsentOtp(input: VerifyConsentOtpInput) {
  const supabase = supabaseAdmin;
  const { data: row, error } = await supabase
    .from('consent_otps')
    .select('id, code_hash, expires_at, used_at')
    .eq('id', input.otpId)
    .single();
  if (error || !row) throw new Error('not_found');
  if (row.used_at) throw new Error('used');
  if (new Date(row.expires_at).getTime() < Date.now()) throw new Error('expired');

  const hash = await sha256(input.code);
  if (hash !== row.code_hash) throw new Error('invalid_code');

  await supabase.from('consent_otps').update({ used_at: new Date().toISOString() }).eq('id', input.otpId);
  return { ok: true };
}
