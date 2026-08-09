import { createServerFn } from '@tanstack/react-start';
import { validateSignupRequestSubmit, handleSignupRequestSubmit } from '@/lib/signup-request-submit.server';

export const signupRequestSubmit = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateSignupRequestSubmit(d))
  .handler(({ data }) => handleSignupRequestSubmit(data));
