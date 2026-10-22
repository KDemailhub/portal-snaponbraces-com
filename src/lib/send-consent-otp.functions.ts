import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateSendConsentOtp, handleSendConsentOtp } from '@/lib/send-consent-otp.server';

export const sendConsentOtp = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateSendConsentOtp(d))
  .handler(({ data, context }) => handleSendConsentOtp(data, context));
