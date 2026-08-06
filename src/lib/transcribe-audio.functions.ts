import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateTranscribeAudio, handleTranscribeAudio } from '@/lib/transcribe-audio.server';

export const transcribeAudio = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateTranscribeAudio(d))
  .handler(({ data, context }) => handleTranscribeAudio(data, context.userId));
