import { createServerFn } from '@tanstack/react-start';
import { validateGetCompanionAssetUrl, handleGetCompanionAssetUrl } from '@/lib/get-companion-asset-url.server';

export const getCompanionAssetUrl = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateGetCompanionAssetUrl(d))
  .handler(({ data }) => handleGetCompanionAssetUrl(data));
