// Lightweight production health check.
// Public endpoint — performs read-only checks only. No secrets, no mutations.
// Safe to call from cron, uptime monitors, or admin UI.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  const startedAt = new Date().toISOString();
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const checks: CheckResult[] = [];

  // 1. REST API reachable — root endpoint always responds with OpenAPI metadata.
  checks.push(await timed('rest_api', async () => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    await res.text();
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` };
    return { ok: true, detail: `HTTP ${res.status}` };
  }));

  // 2. Database reachable — invoke a known public RPC with no side-effects.
  //    `hub_search` requires auth context, so an unauthenticated call should return
  //    a clean 401/permission error (NOT a 500/connection error). Either way the DB
  //    is up if PostgREST returns a structured response.
  checks.push(await timed('database', async () => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/hub_search`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: 'healthcheck' }),
    });
    await res.text();
    // 200 = ran, 401/403 = auth required (DB is up), 4xx with json = up.
    // Only 5xx indicates the DB layer is broken.
    if (res.status >= 500) return { ok: false, detail: `HTTP ${res.status}` };
    return { ok: true, detail: `HTTP ${res.status}` };
  }));

  // 3. Auth service reachable.
  checks.push(await timed('auth_service', async () => {
    const { error } = await supabase.auth.getSession();
    if (error) return { ok: false, detail: error.message };
    return { ok: true };
  }));

  // 4. Storage service reachable.
  checks.push(await timed('storage_service', async () => {
    const { error } = await supabase.storage.listBuckets();
    if (error) return { ok: false, detail: error.message };
    return { ok: true };
  }));

  const allOk = checks.every((c) => c.ok);
  const totalMs = checks.reduce((sum, c) => sum + c.ms, 0);

  return new Response(
    JSON.stringify({
      status: allOk ? 'healthy' : 'degraded',
      checked_at: startedAt,
      total_ms: totalMs,
      checks,
    }, null, 2),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: allOk ? 200 : 503,
    }
  );
});
