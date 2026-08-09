import { createServerFn } from '@tanstack/react-start';
import { validateBookingLinkResolve, handleBookingLinkResolve } from '@/lib/booking-link-resolve.server';

export const bookingLinkResolve = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateBookingLinkResolve(d))
  .handler(({ data }) => handleBookingLinkResolve(data));
