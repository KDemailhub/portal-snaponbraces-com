import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateBookingRequestDecide, handleBookingRequestDecide } from '@/lib/booking-request-decide.server';

export const bookingRequestDecide = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateBookingRequestDecide(d))
  .handler(({ data, context }) => handleBookingRequestDecide(data, context.userId));
