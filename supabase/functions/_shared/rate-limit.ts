/**
 * Edge-function rate limiter — backed by the `check_edge_rate_limit` RPC.
 * Call early in every sensitive handler with a distinct bucket name.
 *
 * Usage:
 *   const rl = await checkRateLimit(adminClient, userId, 'create-user', 5, 60);
 *   if (!rl.ok) return rateLimitResponse(rl, corsHeaders);
 */
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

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
    return data as RateLimitResult;
  } catch {
    return { ok: true, count: 0, limit, window_seconds: windowSeconds };
  }
}

export function rateLimitResponse(rl: RateLimitResult, corsHeaders: Record<string, string>): Response {
  return new Response(
    JSON.stringify({
      error: 'Too many requests. Please slow down.',
      retry_after_seconds: rl.window_seconds,
      limit: rl.limit,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Retry-After': String(rl.window_seconds),
      },
    },
  );
}