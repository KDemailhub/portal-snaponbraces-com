import { createServerFn } from '@tanstack/react-start';
import {
  validateCompanionCounterRespond,
  handleCompanionCounterRespond,
} from '@/lib/appointment-companion-counter-respond.server';

export const companionCounterRespond = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateCompanionCounterRespond(d))
  .handler(({ data }) => handleCompanionCounterRespond(data));