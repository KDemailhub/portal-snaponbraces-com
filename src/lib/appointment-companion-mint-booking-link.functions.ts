import { createServerFn } from '@tanstack/react-start';
import {
  validateMintCompanionBookingLink,
  handleMintCompanionBookingLink,
} from '@/lib/appointment-companion-mint-booking-link.server';

export const mintCompanionBookingLink = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateMintCompanionBookingLink(d))
  .handler(({ data }) => handleMintCompanionBookingLink(data));