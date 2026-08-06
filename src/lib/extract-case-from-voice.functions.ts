import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateExtractCaseFromVoice, handleExtractCaseFromVoice } from '@/lib/extract-case-from-voice.server';

export const extractCaseFromVoice = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateExtractCaseFromVoice(d))
  .handler(({ data, context }) => handleExtractCaseFromVoice(data, context.userId));
