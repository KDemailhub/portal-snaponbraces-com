import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateAutoTagImage, handleAutoTagImage } from '@/lib/auto-tag-image.server';

export const autoTagImage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateAutoTagImage(d))
  .handler(({ data, context }) => handleAutoTagImage(data, context.userId));
