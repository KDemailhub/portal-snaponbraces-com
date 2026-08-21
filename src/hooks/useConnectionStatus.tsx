import { useEffect, useState } from 'react';

/**
 * Verified connectivity — ONE shared probe for the whole app.
 *
 * `navigator.onLine` produces false "offline" states (preview iframes, service
 * workers, VPNs, captive portals) and sometimes never fires the matching
 * `online` event — which used to leave the red pill stuck on screen forever.
 * We therefore treat the browser signal as a *hint* and confirm with a cheap
 * same-origin reachability probe: offline is only declared after two
 * consecutive failed probes, and recovery is automatic on the first success.
 *
 * The store is module-level on purpose: `SubmitButton` now reads connectivity,
 * and a per-component interval would mean one probe per rendered button.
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

let online = true;
let failures = 0;
let started = false;
const listeners = new Set<(v: boolean) => void>();

function set(v: boolean) {
  if (online === v) return;
  online = v;
  listeners.forEach((l) => l(v));
}

async function check() {
  const ok = await probe();
  if (ok) {
    failures = 0;
    set(true);
    return;
  }
  failures += 1;
  if (failures >= FAILURES_BEFORE_OFFLINE) set(false);
}

/** Callable from anywhere that has a stronger signal than the timer (e.g. a failed fetch). */
export function recheckConnection() {
  void check();
}

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;

  // Browser hints only *trigger* a verification, they never decide alone.
  window.addEventListener('online', () => { failures = 0; set(true); void check(); });
  window.addEventListener('offline', () => { void check(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  setInterval(() => { if (document.visibilityState === 'visible') void check(); }, PROBE_INTERVAL_MS);

  if (!navigator.onLine) void check();
}

export function useConnectionStatus() {
  const [value, setValue] = useState(online);

  useEffect(() => {
    start();
    listeners.add(setValue);
    setValue(online);
    return () => { listeners.delete(setValue); };
  }, []);

  return value;
}
