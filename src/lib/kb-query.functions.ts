import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateKbQuery, handleKbQuery } from '@/lib/kb-query.server';

export const kbQuery = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateKbQuery(d))
  .handler(({ data, context }) => handleKbQuery(data, context.userId, context.supabase));
