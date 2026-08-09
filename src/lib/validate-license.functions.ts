import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateValidateLicense, handleValidateLicense } from '@/lib/validate-license.server';

export const validateLicense = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateValidateLicense(d))
  .handler(({ data, context }) => handleValidateLicense(data, context));
