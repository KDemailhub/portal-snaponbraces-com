import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateExtractClinicalFromVoice, handleExtractClinicalFromVoice } from '@/lib/extract-clinical-from-voice.server';

export const extractClinicalFromVoice = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateExtractClinicalFromVoice(d))
  .handler(({ data, context }) => handleExtractClinicalFromVoice(data, context.userId));
