import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateClassifyIntent, handleClassifyIntent } from '@/lib/classify-intent.server';

export const classifyIntent = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateClassifyIntent(d))
  .handler(({ data, context }) => handleClassifyIntent(data, context.userId));
