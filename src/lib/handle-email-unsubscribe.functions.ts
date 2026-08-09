import { createServerFn } from '@tanstack/react-start';
import {
  validateHandleEmailUnsubscribe,
  handleValidateUnsubscribeToken,
  handleProcessUnsubscribe,
} from '@/lib/handle-email-unsubscribe.server';

export const validateEmailUnsubscribeToken = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateHandleEmailUnsubscribe(d))
  .handler(({ data }) => handleValidateUnsubscribeToken(data));

export const processEmailUnsubscribe = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateHandleEmailUnsubscribe(d))
  .handler(({ data }) => handleProcessUnsubscribe(data));
