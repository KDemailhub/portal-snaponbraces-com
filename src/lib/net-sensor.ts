/**
 * Network sensor — the single source of observed network truth for the UI.
 *
 * Two feeds, one bus:
 *   1. The service worker (public/sw-sensor.js) reports failed/timed-out/OK
 *      requests it actually performed. Only available on a published host.
 *   2. A patched `window.fetch` does the same in-page, so dev, the Lovable
 *      preview iframe and any browser with no worker still get the signal.
 *
 * Both feeds carry a HARD TIMEOUT. A hung request (signal present, nothing
 * moving) previously spun forever and the submit guard spun with it; now it
 * fails with copy the user can act on, and the degraded state resolves instead
 * of hanging. The page still never declares "offline" from these events alone —
 * they only trigger the verified probe in useConnectionStatus.
 */

export type NetEvent = {
  kind: 'ok' | 'fail' | 'timeout';
  url: string;
  critical: boolean;
  /** 'sw' when observed by the worker, 'page' when observed in-page. */
  via: 'sw' | 'page';
};

const CRITICAL_TIMEOUT_MS = 15_000;
const OTHER_TIMEOUT_MS = 30_000;

export const NETWORK_TIMEOUT_MESSAGE =
  "This didn't reach the server, so nothing was saved. Check your connection and try again.";

export class NetworkTimeoutError extends Error {
  readonly isNetworkTimeout = true;
  constructor(public url: string) {
    super(NETWORK_TIMEOUT_MESSAGE);
    this.name = 'NetworkTimeoutError';
  }
}

const listeners = new Set<(e: NetEvent) => void>();

export function onNetEvent(fn: (e: NetEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(e: NetEvent) {
  listeners.forEach((fn) => {
    try { fn(e); } catch { /* a listener must never break a request */ }
  });
}

function isCritical(url: string): boolean {
  return /\/(api|_serverFn)\//.test(url) || /supabase\.co\//.test(url) || url.includes('/rest/v1/');
}

function isProbe(url: string): boolean {
  return url.includes('/api/public/ping');
}

let installed = false;

/** Idempotent. Safe to call from any client entry point. */
export function installNetSensor(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  // Feed 1 — the worker tells us what really happened on the wire.
  try {
    navigator.serviceWorker?.addEventListener('message', (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.source !== 'sw-net-sensor') return;
      emit({ kind: data.kind, url: String(data.url ?? ''), critical: !!data.critical, via: 'sw' });
    });
  } catch { /* no worker support */ }

  // Feed 2 — in-page observation plus the hard timeout.
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

    // The probe manages its own abort budget; never report on it (that would
    // make the probe's own failure look like independent evidence).
    if (isProbe(url)) return originalFetch(input as RequestInfo, init);

    const critical = isCritical(url);
    const timeout = critical ? CRITICAL_TIMEOUT_MS : OTHER_TIMEOUT_MS;

    const controller = new AbortController();
    const external = init?.signal ?? (input instanceof Request ? input.signal : null);
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', () => controller.abort(), { once: true });
    }
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);

    try {
      const response = await originalFetch(input as RequestInfo, { ...init, signal: controller.signal });
      emit({ kind: 'ok', url, critical, via: 'page' });
      return response;
    } catch (error) {
      if (timedOut) {
        emit({ kind: 'timeout', url, critical, via: 'page' });
        throw new NetworkTimeoutError(url);
      }
      // A caller-initiated abort is not a network fact.
      if (!external?.aborted) emit({ kind: 'fail', url, critical, via: 'page' });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}
