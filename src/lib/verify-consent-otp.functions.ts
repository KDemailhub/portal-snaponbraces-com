import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateVerifyConsentOtp, handleVerifyConsentOtp } from '@/lib/verify-consent-otp.server';

export const verifyConsentOtp = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateVerifyConsentOtp(d))
  .handler(({ data }) => handleVerifyConsentOtp(data));
