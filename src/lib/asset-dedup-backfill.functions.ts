import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateAssetDedupBackfill, handleAssetDedupBackfill } from '@/lib/asset-dedup-backfill.server';

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export const assetDedupBackfill = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateAssetDedupBackfill(d))
  .handler(async ({ data, context }) => {
    const result = await handleAssetDedupBackfill(data, context);
    return { ...result, sample: result.sample as unknown as JsonValue[] };
  });
