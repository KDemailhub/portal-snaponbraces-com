import { useEffect, useRef, useState } from 'react';

/**
 * Verified connectivity.
 *
 * `navigator.onLine` produces false "offline" states (preview iframes, service
 * workers, VPNs, captive portals) and sometimes never fires the matching
 * `online` event — which used to leave the red pill stuck on screen forever.
 * We therefore treat the browser signal as a *hint* and confirm with a cheap
 * same-origin reachability probe: offline is only declared after two
 * consecutive failed probes, and recovery is automatic on the first success.
 */
const PROBE_URL = '/favicon.ico';
const PROBE_INTERVAL_MS = 20_000;
const FAILURES_BEFORE_OFFLINE = 2;

async function probe(): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    await fetch(`${PROBE_URL}?_p=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    clearTimeout(t);
    return true;
  } catch {
    return false;
  }
}

export function useConnectionStatus() {
  const [online, setOnline] = useState(true);
  const failures = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      const ok = await probe();
      if (cancelled) return;
      if (ok) {
        failures.current = 0;
        setOnline(true);
        return;
      }
      failures.current += 1;
      if (failures.current >= FAILURES_BEFORE_OFFLINE) setOnline(false);
    };

    // Browser hints only *trigger* a verification, they never decide alone.
    const onUp = () => { failures.current = 0; setOnline(true); void check(); };
    const onDown = () => { void check(); };
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };

    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    document.addEventListener('visibilitychange', onVisible);
    const id = setInterval(() => { if (document.visibilityState === 'visible') void check(); }, PROBE_INTERVAL_MS);

    if (typeof navigator !== 'undefined' && !navigator.onLine) void check();

    return () => {
      cancelled = true;
      clearInterval(id);
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return online;
}
