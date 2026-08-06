import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateAiCaptureReview, handleAiCaptureReview } from '@/lib/ai-capture-review.server';

export const aiCaptureReview = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateAiCaptureReview(d))
  .handler(({ data, context }) => handleAiCaptureReview(data, context.userId));
