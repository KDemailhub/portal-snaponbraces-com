import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const placeShopOrder = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const { validateShopOrder, handleShopOrder } = await import('@/lib/shop-order.server');
    return handleShopOrder(validateShopOrder(data), {
      userId: context.userId,
      supabase: context.supabase as never,
    });
  });
