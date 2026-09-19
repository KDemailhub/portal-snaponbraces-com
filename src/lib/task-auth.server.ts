/**
 * Shared auth for the scheduled background routes
 * (/api/public/tasks/*). Two accepted credentials:
 *
 *   1. CRON_TASK_KEY — the deploy-time secret (manual runs, external schedulers).
 *   2. public.task_keys('cron') — the key the database scheduler and the
 *      wake-on-event nudge use. It is generated inside the database and is
 *      readable only by the service role, so it never needs a human to copy it.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyTaskKey(request: Request): Promise<boolean> {
  const provided = request.headers.get('x-task-key');
  if (!provided) return false;

  const envKey = process.env['CRON_TASK_KEY'];
  if (envKey && timingSafeEqual(provided, envKey)) return true;

  try {
    const { data } = await (supabaseAdmin as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          eq: (c: string, v: string) => { maybeSingle: () => Promise<{ data: { secret?: string } | null }> };
        };
      };
    })
      .from('task_keys')
      .select('secret')
      .eq('name', 'cron')
      .maybeSingle();
    const dbKey = data?.secret;
    if (dbKey && timingSafeEqual(provided, dbKey)) return true;
  } catch (e) {
    console.error('verifyTaskKey lookup failed', e);
  }
  return false;
}
