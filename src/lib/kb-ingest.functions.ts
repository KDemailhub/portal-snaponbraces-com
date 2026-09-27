import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateKbIngest, handleKbIngest } from '@/lib/kb-ingest.server';

export const kbIngest = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateKbIngest(d))
  .handler(({ data, context }) => handleKbIngest(data, context.userId, context.supabase));
