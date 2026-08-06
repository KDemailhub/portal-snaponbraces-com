import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateParseDocument, handleParseDocument } from '@/lib/parse-document.server';

export const parseDocument = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateParseDocument(d))
  .handler(({ data, context }) => handleParseDocument(data, context.userId));
