import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { validateBookingRequestSubmit, handleBookingRequestSubmit } from '@/lib/booking-request-submit.server';

export const bookingRequestSubmit = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateBookingRequestSubmit(d))
  .handler(({ data }) => {
    const request = getRequest();
    const ip = request?.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    return handleBookingRequestSubmit(data, ip);
  });
