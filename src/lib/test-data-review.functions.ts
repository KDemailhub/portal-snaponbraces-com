import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const reviewTestData = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { readTestDataCandidates } = await import('@/lib/test-data-review.server');
    return readTestDataCandidates(context.supabase, context.userId);
  });