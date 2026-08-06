import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateAppointmentChangeDecide, handleAppointmentChangeDecide } from '@/lib/appointment-change-decide.server';

export const appointmentChangeDecide = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateAppointmentChangeDecide(d))
  .handler(({ data, context }) => handleAppointmentChangeDecide(data, context.userId));
