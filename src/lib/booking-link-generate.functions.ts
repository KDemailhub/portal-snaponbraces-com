import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateBookingLinkGenerate, handleBookingLinkGenerate } from '@/lib/booking-link-generate.server';

export const bookingLinkGenerate = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateBookingLinkGenerate(d))
  .handler(({ data, context }) => handleBookingLinkGenerate(data, context.userId));
