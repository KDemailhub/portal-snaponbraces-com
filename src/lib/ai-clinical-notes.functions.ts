import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateAiClinicalNotes, handleAiClinicalNotes } from '@/lib/ai-clinical-notes.server';

export const aiClinicalNotes = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateAiClinicalNotes(d))
  .handler(({ data, context }) => handleAiClinicalNotes(data, context.userId));
