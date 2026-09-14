import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import {
  validateShopLinkGenerate, handleShopLinkGenerate,
  validateShopLinkToken, handleShopLinkResolve,
  validateShopLinkOrder, handleShopLinkOrder,
} from '@/lib/shop-link.server';

/** Staff-only: mint an external browse link for one named recipient. */
export const generateShopLink = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateShopLinkGenerate(d))
  .handler(({ data, context }) =>
    handleShopLinkGenerate(data, { userId: context.userId, supabase: context.supabase }));

/** Public: the catalogue a valid, unexpired, PIN-cleared link may show. */
export const resolveShopLink = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateShopLinkToken(d))
  .handler(({ data }) => handleShopLinkResolve(data));

/** Public: turn the recipient's basket into a sent estimate. */
export const placeShopLinkOrder = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateShopLinkOrder(d))
  .handler(({ data }) => handleShopLinkOrder(data));
