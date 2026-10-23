import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validatePatientLogin, handleCreatePatientLogin } from '@/lib/patient-portal-login.server';

export const createPatientLogin = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validatePatientLogin(d))
  .handler(({ data, context }) => handleCreatePatientLogin(data, context as never));
