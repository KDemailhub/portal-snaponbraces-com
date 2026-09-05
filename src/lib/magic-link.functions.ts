import { createServerFn } from '@tanstack/react-start';
import { validateMagicLinkInput, handleMagicLinkRequest } from '@/lib/magic-link.server';

/**
 * Public: anyone may ask for a link, but only patients and external doctors
 * ever receive one. The reply is identical either way.
 */
export const requestMagicLink = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateMagicLinkInput(d))
  .handler(({ data }) => handleMagicLinkRequest(data));
