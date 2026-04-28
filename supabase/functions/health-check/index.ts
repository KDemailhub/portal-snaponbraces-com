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
  // Use anon client — checks run under public/RLS-restricted access only.
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  const checks: CheckResult[] = [];

  // 1. DB connectivity — count rows on a tiny lookup table that is RLS-public-readable.
  checks.push(await timed('db_connectivity', async () => {
    const { error } = await supabase.from('profiles').select('id', { count: 'exact', head: true }).limit(1);
    if (error) return { ok: false, detail: error.message };
    return { ok: true };
  }));

  // 2. Auth service reachable — calling getSession with no token should still respond cleanly.
  checks.push(await timed('auth_service', async () => {
    const { error } = await supabase.auth.getSession();
    if (error) return { ok: false, detail: error.message };
    return { ok: true };
  }));

  // 3. Storage reachable — list buckets metadata (cheap call).
  checks.push(await timed('storage_service', async () => {
    const { error } = await supabase.storage.listBuckets();
    if (error) return { ok: false, detail: error.message };
    return { ok: true };
  }));

  // 4. Recent activity — confirm event pipeline is alive (last event in past 7 days).
  checks.push(await timed('event_pipeline', async () => {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from('patient_events')
      .select('created_at')
      .gte('created_at', sevenDaysAgo)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) return { ok: false, detail: error.message };
    if (!data || data.length === 0) return { ok: false, detail: 'no events in last 7 days' };
    return { ok: true, detail: `last event ${data[0].created_at}` };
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
