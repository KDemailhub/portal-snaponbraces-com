import { createServerFn } from '@tanstack/react-start';
import { validateAlignerConfirmToken, handleAlignerConfirmToken } from '@/lib/aligner-confirm-token.server';

export const alignerConfirmToken = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateAlignerConfirmToken(d))
  .handler(({ data }) => handleAlignerConfirmToken(data));
