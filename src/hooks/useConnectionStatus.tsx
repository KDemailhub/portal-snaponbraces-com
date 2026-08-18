import { useEffect, useRef, useState } from 'react';
import { onNetEvent } from '@/lib/net-sensor';

/**
 * Verified connectivity, driven by observation rather than polling.
 *
 * `navigator.onLine` produces false "offline" states (preview iframes, service
 * workers, VPNs, captive portals) and sometimes never fires the matching
 * `online` event, so it is only ever a HINT here. The decision comes from a
 * cheap uncacheable probe.
 *
 * Why the probe target matters: it must be a NetworkOnly path. The old
 * /favicon.ico probe could be answered from the service worker's own cache,
 * which reports "online" with the network gone.
 *
 * Why the sensor matters: polling alone left a ~40s window where the worker had
 * already fallen back to cached HTML while the page still claimed to be online —
 * exactly the failure Tier 0 exists to abolish. Any observed request failure or
 * timeout (from the worker or in-page) now triggers an immediate probe, so the
 * banner follows the wire by a second or two, not half a minute.
 */
const PROBE_URL = '/api/public/ping';
const PROBE_INTERVAL_MS = 20_000;
const FAILURES_BEFORE_OFFLINE = 2;
/** How long a failed/timed-out critical request keeps the UI in "degraded". */
const DEGRADED_TTL_MS = 20_000;

async function probe(): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(`${PROBE_URL}?_p=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    clearTimeout(t);
    // A worker-served fallback would be a lie; only a real response counts.
    return res.ok || res.status === 204;
  } catch {
    return false;
  }
}

export type NetworkHealth = {
  online: boolean;
  /** Reachable, but a request recently failed or was capped by the timeout. */
  degraded: boolean;
};

export function useNetworkHealth(): NetworkHealth {
  const [online, setOnline] = useState(true);
  const [degradedAt, setDegradedAt] = useState<number | null>(null);
  const failures = useRef(0);
  const checking = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      if (checking.current) return;
      checking.current = true;
      try {
        const ok = await probe();
        if (cancelled) return;
        if (ok) {
          failures.current = 0;
          setOnline(true);
          return;
        }
        failures.current += 1;
        if (failures.current >= FAILURES_BEFORE_OFFLINE) setOnline(false);
      } finally {
        checking.current = false;
      }
    };

    // Browser hints only *trigger* a verification, they never decide alone.
    const onUp = () => { failures.current = 0; setOnline(true); setDegradedAt(null); void check(); };
    const onDown = () => { void check(); };
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };

    // Sensor feed: what actually happened on the wire.
    const stop = onNetEvent((e) => {
      if (cancelled) return;
      if (e.kind === 'ok') {
        failures.current = 0;
        setOnline(true);
        if (e.critical) setDegradedAt(null);
        return;
      }
      if (e.critical) setDegradedAt(Date.now());
      // Verify immediately instead of waiting for the next poll tick — but two
      // failed probes are still required before declaring offline, so run the
      // pair back-to-back with a short gap rather than trusting one result.
      void (async () => {
        await check();
        if (cancelled) return;
        await new Promise((r) => setTimeout(r, 1500));
        if (!cancelled) await check();
      })();
    });

    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    document.addEventListener('visibilitychange', onVisible);
    const id = setInterval(() => { if (document.visibilityState === 'visible') void check(); }, PROBE_INTERVAL_MS);

    if (typeof navigator !== 'undefined' && !navigator.onLine) void check();

    return () => {
      cancelled = true;
      stop();
      clearInterval(id);
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Degraded is self-clearing: a stuck warning is as useless as none.
  useEffect(() => {
    if (degradedAt == null) return;
    const t = setTimeout(() => setDegradedAt(null), DEGRADED_TTL_MS);
    return () => clearTimeout(t);
  }, [degradedAt]);

  return { online, degraded: online && degradedAt != null };
}

/** Boolean form used by the banner, the pill and every SubmitButton. */
export function useConnectionStatus(): boolean {
  return useNetworkHealth().online;
}
