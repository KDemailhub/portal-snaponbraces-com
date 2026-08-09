import { createServerFn } from '@tanstack/react-start';
import { validateSendTransactionalEmail, handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';

export const sendTransactionalEmail = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateSendTransactionalEmail(d))
  .handler(({ data }) => handleSendTransactionalEmail(data));
