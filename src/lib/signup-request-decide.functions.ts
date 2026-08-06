import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateSignupRequestDecide, handleSignupRequestDecide } from '@/lib/signup-request-decide.server';

export const signupRequestDecide = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateSignupRequestDecide(d))
  .handler(({ data, context }) => handleSignupRequestDecide(data, context));
