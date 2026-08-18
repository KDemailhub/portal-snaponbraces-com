/* eslint-disable no-undef */
/**
 * SW-as-sensor (Tier 0, Turn 0).
 *
 * Imported by the generated Workbox worker BEFORE any route is registered, so
 * every strategy (NetworkFirst navigations, NetworkOnly API/Supabase calls)
 * goes through the patched fetch below. Two jobs:
 *
 * 1. HARD TIMEOUT for uncacheable traffic. A hung request — signal present but
 *    nothing moving, the common operatory case — used to spin forever, and the
 *    SubmitButton guard span with it. Capped requests fail loudly instead, so
 *    the user learns "this didn't reach the server" and retries, rather than
 *    assuming it saved.
 *
 * 2. OBSERVATION. The worker is the only place that knows a request actually
 *    failed or timed out. It reports that to every open page, which then
 *    verifies with a probe instead of waiting up to 40s for its poll interval.
 *    The page never decides connectivity from this message alone.
 */
(() => {
  const NAV_TIMEOUT_MS = 8000;      // navigations already fall back at 4s in Workbox
  // Deliberately LONGER than the in-page cap (15s in src/lib/net-sensor.ts) so
  // the page's own timer fires first and the user sees the plain-language
  // "this didn't reach the server" copy. This is the backstop for requests the
  // page never sees (background revalidation, worker-initiated fetches).
  const CRITICAL_TIMEOUT_MS = 20000; // Supabase / server functions / API
  const OTHER_TIMEOUT_MS = 30000;

  const originalFetch = self.fetch.bind(self);

  const isCritical = (url) =>
    /\/(api|_serverFn)\//.test(url) || /supabase\.co\//.test(url) || url.includes('/rest/v1/');

  let lastBroadcast = 0;
  async function broadcast(payload) {
    const now = Date.now();
    // Never spam: one report per second is enough to trigger a probe.
    if (payload.kind !== 'timeout' && now - lastBroadcast < 1000) return;
    lastBroadcast = now;
    try {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of list) client.postMessage({ source: 'sw-net-sensor', ...payload });
    } catch {
      /* no open pages */
    }
  }

  self.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
    const mode = (init && init.mode) || (input && input.mode) || '';
    const critical = isCritical(url);
    const timeout = mode === 'navigate' ? NAV_TIMEOUT_MS : critical ? CRITICAL_TIMEOUT_MS : OTHER_TIMEOUT_MS;

    const controller = new AbortController();
    const external = (init && init.signal) || (input && input.signal) || null;
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', () => controller.abort(), { once: true });
    }
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);

    try {
      const response = await originalFetch(input, { ...(init || {}), signal: controller.signal });
      void broadcast({ kind: 'ok', url, critical });
      return response;
    } catch (error) {
      if (timedOut) {
        void broadcast({ kind: 'timeout', url, critical, timeout });
        throw new Error(`Request timed out after ${Math.round(timeout / 1000)}s: ${url}`);
      }
      void broadcast({ kind: 'fail', url, critical });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
})();
