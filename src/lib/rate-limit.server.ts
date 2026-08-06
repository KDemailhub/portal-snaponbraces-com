/**
 * Server-side rate limiter — backed by the `check_edge_rate_limit` RPC.
 * Node/TanStack Start port of supabase/functions/_shared/rate-limit.ts.
 *
 * Usage inside a server-fn handler:
 *   const rl = await checkRateLimit(admin, userId, 'create-user', 5, 60);
 *   if (!rl.ok) throw new RateLimitError(rl);
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface RateLimitResult {
  ok: boolean;
  count: number;
  limit: number;
  window_seconds: number;
}

export async function checkRateLimit(
  client: SupabaseClient,
  userId: string | null,
  bucket: string,
  limit = 10,
  windowSeconds = 60,
): Promise<RateLimitResult> {
  try {
    const { data, error } = await client.rpc('check_edge_rate_limit', {
      _user_id: userId,
      _bucket: bucket,
      _limit: limit,
      _window_seconds: windowSeconds,
    });
    if (error || !data) {
      // Fail-open: do not lock users out if the limiter itself errors.
      return { ok: true, count: 0, limit, window_seconds: windowSeconds };
    }
    return data as unknown as RateLimitResult;
  } catch {
    return { ok: true, count: 0, limit, window_seconds: windowSeconds };
  }
}

export class RateLimitError extends Error {
  status = 429;
  retryAfterSeconds: number;
  constructor(rl: RateLimitResult) {
    super('Too many requests. Please slow down.');
    this.retryAfterSeconds = rl.window_seconds;
  }
}