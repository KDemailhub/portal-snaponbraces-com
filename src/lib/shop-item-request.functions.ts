import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const submitShopItemRequest = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const m = await import('@/lib/shop-item-request.server');
    return m.handleSubmitItemRequest(m.validateItemRequest(data), { userId: context.userId, supabase: context.supabase as never });
  });

export const uploadShopRequestImage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const m = await import('@/lib/shop-item-request.server');
    return m.handleUploadRequestImage(data, { userId: context.userId, supabase: context.supabase as never });
  });

export const decideShopItemRequest = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const m = await import('@/lib/shop-item-request.server');
    return m.handleDecideItemRequest(m.validateDecide(data), { userId: context.userId });
  });
