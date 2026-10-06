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
    return m.handleDecideItemRequest(m.validateDecide(data), { userId: context.userId, supabase: context.supabase as never });
  });

export const signShopRequestImages = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const m = await import('@/lib/shop-item-request.server');
    return m.handleSignRequestImages(data, { userId: context.userId, supabase: context.supabase as never });
  });

export const archiveShopItemRequest = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const m = await import('@/lib/shop-item-request.server');
    return m.handleArchiveItemRequest(data, { userId: context.userId, supabase: context.supabase as never });
  });

export const deleteShopRequestImage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const m = await import('@/lib/shop-item-request.server');
    return m.handleDeleteRequestImage(data, { userId: context.userId, supabase: context.supabase as never });
  });

export const purgeShopItemRequest = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ data, context }) => {
    const m = await import('@/lib/shop-item-request.server');
    return m.handlePurgeItemRequest(data, { userId: context.userId, supabase: context.supabase as never });
  });
