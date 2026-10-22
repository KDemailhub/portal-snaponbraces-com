/** verify-consent-otp — validates a 6-digit OTP for Tier-1 e-signature. */

export interface VerifyConsentOtpInput { otpId: string; code: string; }

export function validateVerifyConsentOtp(data: unknown): VerifyConsentOtpInput {
  const d = (data ?? {}) as Partial<VerifyConsentOtpInput>;
  if (!d.otpId || !d.code) throw new Error('missing_fields');
  return { otpId: d.otpId, code: d.code };
}

export async function handleVerifyConsentOtp(_input: VerifyConsentOtpInput): Promise<{ ok: boolean }> {
  throw new Error('Reopen signing: verification now completes together with signature saving');
}
