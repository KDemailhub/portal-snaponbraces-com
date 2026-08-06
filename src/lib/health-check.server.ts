/**
 * health-check — public, read-only, no secrets, no mutations.
 * Safe to call from cron, uptime monitors, or admin UI.
 */
import { createClient } from '@supabase/supabase-js';

type CheckResult = {
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
};

async function timed(name: string, fn: () => Promise<{ ok: boolean; detail?: string }>): Promise<CheckResult> {
  const start = Date.now();
  try {
    const { ok, detail } = await fn();
    return { name, ok, ms: Date.now() - start, detail };
  } catch (e) {
    return { name, ok: false, ms: Date.now() - start, detail: (e as Error).message };
  }
}

export async function handleHealthCheck() {
  const startedAt = new Date().toISOString();
  const SUPABASE_URL = process.env['SUPABASE_URL'];
  const SUPABASE_ANON_KEY = process.env['SUPABASE_ANON_KEY'] || process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Missing Supabase environment variable(s): SUPABASE_URL / SUPABASE_ANON_KEY.');
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const checks: CheckResult[] = [];

  checks.push(
    await timed('rest_api', async () => {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/`, { headers: { apikey: SUPABASE_ANON_KEY } });
      await res.text();
      if (res.status >= 500) return { ok: false, detail: `HTTP ${res.status}` };
      return { ok: true, detail: `HTTP ${res.status}` };
    }),
  );

  checks.push(
    await timed('database', async () => {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/hub_search`, {
        method: 'POST',
        headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: 'healthcheck' }),
      });
      await res.text();
      if (res.status >= 500) return { ok: false, detail: `HTTP ${res.status}` };
      return { ok: true, detail: `HTTP ${res.status}` };
    }),
  );

  checks.push(
    await timed('auth_service', async () => {
      const { error } = await supabase.auth.getSession();
      if (error) return { ok: false, detail: error.message };
      return { ok: true };
    }),
  );

  checks.push(
    await timed('storage_service', async () => {
      const { error } = await supabase.storage.listBuckets();
      if (error) return { ok: false, detail: error.message };
      return { ok: true };
    }),
  );

  const allOk = checks.every((c) => c.ok);
  const totalMs = checks.reduce((sum, c) => sum + c.ms, 0);

  return {
    status: allOk ? 'healthy' : 'degraded',
    checked_at: startedAt,
    total_ms: totalMs,
    checks,
  };
}
