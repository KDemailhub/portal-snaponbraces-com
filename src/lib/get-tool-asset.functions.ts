import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateGetToolAsset, handleGetToolAsset } from '@/lib/get-tool-asset.server';

export const getToolAsset = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateGetToolAsset(d))
  .handler(({ data, context }) => handleGetToolAsset(data, context.supabase));
