import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateAssetDedupBackfill, handleAssetDedupBackfill } from '@/lib/asset-dedup-backfill.server';

export const assetDedupBackfill = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateAssetDedupBackfill(d))
  .handler(({ data, context }) => handleAssetDedupBackfill(data, context));
