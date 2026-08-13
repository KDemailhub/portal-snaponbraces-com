/**
 * Server-side rate limiter — backed by the `check_edge_rate_limit` RPC.
 * Node/TanStack Start port of supabase/functions/_shared/rate-limit.ts.
 *
 * Usage inside a server-fn handler:
 *   const rl = await checkRateLimit(admin, userId, 'create-user', 5, 60);
 *   if (!rl.ok) throw new RateLimitError(rl);
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getRequest } from '@tanstack/react-start/server';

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

/** Best-effort caller IP for public (token-gated) endpoints. */
export function requestIp(): string {
  try {
    const req = getRequest();
    return (
      req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || req?.headers.get('cf-connecting-ip')
      || 'unknown'
    );
  } catch {
    return 'unknown';
  }
}

async function shortHash(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

/**
 * Abuse guard for anonymous, token-gated endpoints: caps requests per IP and
 * per token so a leaked or guessed link cannot be hammered. Fails open when
 * the limiter itself errors (see checkRateLimit).
 */
export async function guardPublicToken(
  client: SupabaseClient,
  name: string,
  token: string,
  opts: { ipLimit?: number; ipWindow?: number; tokenLimit?: number; tokenWindow?: number } = {},
): Promise<void> {
  const ipHash = await shortHash(requestIp() + '|public-token-salt');
  const tokHash = await shortHash(token);
  const ipRl = await checkRateLimit(client, null, `${name}:ip:${ipHash}`, opts.ipLimit ?? 60, opts.ipWindow ?? 60);
  if (!ipRl.ok) throw new RateLimitError(ipRl);
  const tokRl = await checkRateLimit(client, null, `${name}:tok:${tokHash}`, opts.tokenLimit ?? 200, opts.tokenWindow ?? 3600);
  if (!tokRl.ok) throw new RateLimitError(tokRl);
}

export class PinLockoutError extends Error {
  status = 429;
  constructor() {
    super('Too many incorrect PIN attempts. Please try again in 15 minutes.');
  }
}

/**
 * PIN lockout: 5 wrong attempts per token+IP per 15 minutes. Call only on a
 * failed PIN check so correct entries are never penalised.
 */
export async function registerFailedPin(
  client: SupabaseClient,
  name: string,
  token: string,
): Promise<void> {
  const ipHash = await shortHash(requestIp() + '|pin-salt');
  const tokHash = await shortHash(token);
  const rl = await checkRateLimit(client, null, `${name}:pin:${tokHash}:${ipHash}`, 5, 900);
  if (!rl.ok) throw new PinLockoutError();
}