import { useEffect, useState } from 'react';

/**
 * THE CONNECTION SENSOR (Tier C step 3) — three states, one shared store.
 *
 * The service worker is the sensor. It is the only party that sees what actually
 * happened to a request: whether a NetworkFirst navigation fell back to the
 * cached shell, whether a NetworkOnly request failed, or whether it exceeded the
 * timeout. It postMessages `CONNECTION_SIGNAL` to every client on the FIRST such
 * event, and posts recovery on the first success. The page never has to infer.
 *
 * The page keeps its own probe as a FALLBACK ONLY, for the unserviced case: dev,
 * the Lovable preview iframe, and the first load before the worker controls the
 * page. That probe hits `/api/public/ping`, which is registered NetworkOnly in
 * the worker — a probe a cache can answer is not a probe.
 *
 * States:
 *   online   — the last real request completed
 *   degraded — the last real request did NOT complete in time. Fires on the
 *              FIRST event. Reads still work; saving is allowed but warned about.
 *   offline  — a request failed outright, or a navigation fell back to cache, or
 *              two consecutive probes failed.
 *
 * Previous behaviour (kept only as the unserviced fallback) needed two probes at
 * a 20s interval to agree, leaving up to ~40s in which the user saw a cached
 * shell, no offline strip, and enabled submit buttons.
 */
export type ConnectionState = 'online' | 'degraded' | 'offline';

/** NetworkOnly in the worker. Never make this a cacheable path. */
export const PROBE_URL = '/api/public/ping';
const PROBE_TIMEOUT_MS = 4_000;
const PROBE_INTERVAL_MS = 10_000;
/** While not healthy, re-probe fast so recovery is not 20s late either. */
const PROBE_INTERVAL_UNHEALTHY_MS = 5_000;
/** A degraded state with no further signal decays back to online. */
const DEGRADED_TTL_MS = 15_000;

let state: ConnectionState = 'online';
let lastReason: string | null = null;
let failures = 0;
let started = false;
let degradeTimer: ReturnType<typeof setTimeout> | null = null;

const listeners = new Set<(s: ConnectionState) => void>();

function emit() {
  listeners.forEach((l) => l(state));
}

function setState(next: ConnectionState, reason: string) {
  lastReason = reason;
  if (degradeTimer) { clearTimeout(degradeTimer); degradeTimer = null; }
  // A degraded blip that is never contradicted must not stick forever: after the
  // TTL we optimistically return to online and let the next real request decide.
  if (next === 'degraded') {
    degradeTimer = setTimeout(() => {
      if (state === 'degraded') { state = 'online'; lastReason = 'degraded-ttl-expired'; emit(); }
    }, DEGRADED_TTL_MS);
  }
  if (state === next) return;
  state = next;
  emit();
}

/** Current state without subscribing (for non-React callers). */
export function connectionState(): ConnectionState { return state; }
export function connectionReason(): string | null { return lastReason; }

/**
 * Report the outcome of a REAL request. This is the same class of evidence the
 * worker uses, so callers with a stronger signal than the timer (a failed fetch,
 * a request that blew its hard timeout) should call it.
 */
export function reportRequestOutcome(outcome: 'ok' | 'slow' | 'failed', reason = 'client-request') {
  if (outcome === 'ok') { failures = 0; setState('online', reason); return; }
  if (outcome === 'slow') { if (state === 'online') setState('degraded', reason); return; }
  failures += 1;
  setState('offline', reason);
}

async function probe(): Promise<'ok' | 'failed'> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`${PROBE_URL}?_p=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    return res.ok || res.status === 204 ? 'ok' : 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(t);
  }
}

/** The unserviced fallback path: first failure => degraded, second => offline. */
async function check() {
  const r = await probe();
  if (r === 'ok') { failures = 0; setState('online', 'probe-ok'); return; }
  failures += 1;
  if (failures === 1) setState('degraded', 'probe-failed-once');
  else setState('offline', 'probe-failed-twice');
}

/** Callable from anywhere that has a stronger signal than the timer. */
export function recheckConnection() { void check(); }

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;

  // 1. THE SENSOR: the worker tells us what happened, first event wins.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      const d = event.data as { type?: string; state?: ConnectionState; reason?: string } | null;
      if (!d || d.type !== 'CONNECTION_SIGNAL' || !d.state) return;
      if (d.state === 'online') { failures = 0; setState('online', d.reason ?? 'sw-ok'); return; }
      if (d.state === 'degraded') {
        setState('degraded', d.reason ?? 'sw-degraded');
        // Escalate: the worker saw a real request fail or time out. A probe now
        // decides degraded-vs-offline within one probe timeout (~4s) instead of
        // waiting for the slow tick.
        void check();
        return;
      }
      failures = Math.max(failures, 2);
      setState('offline', d.reason ?? 'sw-offline');
    });
  }

  // 2. Browser hints only TRIGGER verification, they never decide alone.
  window.addEventListener('online', () => { failures = 0; setState('online', 'browser-online'); void check(); });
  window.addEventListener('offline', () => { setState('degraded', 'browser-offline-hint'); void check(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });

  // 3. The fallback probe. When the worker controls the page it is the sensor and
  //    the probe only runs on the slow tick, as a liveness backstop; unserviced,
  //    the probe IS the sensor and runs on the fast tick until healthy.
  //    The probe keeps running even when the worker controls the page, because a
  //    sensor only sees traffic that happens: an IDLE tab makes no requests, so
  //    without a heartbeat a dropped network would go unnoticed until the user's
  //    next action. The probe is that heartbeat AND the traffic the worker
  //    observes, which is why it must stay NetworkOnly.
  const tick = () => {
    if (document.visibilityState !== 'visible') return;
    void check();
  };
  let beat = 0;
  setInterval(() => {
    beat += 1;
    // 5s while unhealthy (recovery must not be late either), 10s when healthy.
    const every = state === 'online' ? PROBE_INTERVAL_MS / PROBE_INTERVAL_UNHEALTHY_MS : 1;
    if (beat % every === 0) tick();
  }, PROBE_INTERVAL_UNHEALTHY_MS);

  if (!navigator.onLine) void check();
}

/** Tri-state connectivity. */
export function useConnectionState(): ConnectionState {
  const [value, setValue] = useState<ConnectionState>(state);
  useEffect(() => {
    start();
    listeners.add(setValue);
    setValue(state);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}

/**
 * Back-compatible boolean: "can a write reach the server at all".
 * DEGRADED counts as usable — a slow connection is warned about, not refused.
 */
export function useConnectionStatus(): boolean {
  return useConnectionState() !== 'offline';
}
