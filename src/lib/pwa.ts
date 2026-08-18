/**
 * The ONLY service-worker registrar in this app.
 *
 * Tier 0 offline (see docs/local-first.md): the worker caches the app shell so
 * an installed app opens with no network. It stores NO patient writes — there is
 * no queue, no outbox, no local database.
 *
 * How it interacts with server-rendered routes: this app is SSR, so there is no
 * built index.html to precache. Every navigation is handled NETWORK-FIRST at
 * runtime, which means a fresh deploy is served from the server on the very next
 * navigation; the cached HTML copy is only used when the network fails or times
 * out. `/offline.html` is the last-resort page for a route never visited before.
 * Share-link and API routes are NetworkOnly, so a revoked link can never replay.
 *
 * Registration is refused in dev, inside an iframe, on any Lovable preview host,
 * and on `?sw=off` — and in those contexts any existing registration for
 * `/sw.js` is removed so a stale worker cannot serve deleted chunks.
 */

type UpdateListener = () => void;

let needRefresh = false;
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;
const listeners = new Set<UpdateListener>();

export function onUpdateAvailable(fn: UpdateListener): () => void {
  listeners.add(fn);
  if (needRefresh) fn();
  return () => listeners.delete(fn);
}

export function isUpdateAvailable(): boolean {
  return needRefresh;
}

/** Activates the waiting worker and reloads. No silent mid-session swap. */
export async function applyPendingUpdate(): Promise<void> {
  if (applyUpdate) await applyUpdate(true);
  else window.location.reload();
}

function isRefusedContext(): boolean {
  if (!import.meta.env.PROD) return true;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return true;
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  const host = window.location.hostname;
  if (host.startsWith('id-preview--') || host.startsWith('preview--')) return true;
  const previewSuffixes = ['lovableproject.com', 'lovableproject-dev.com', 'beta.lovable.dev'];
  if (previewSuffixes.some((s) => host === s || host.endsWith(`.${s}`))) return true;
  if (new URLSearchParams(window.location.search).has('sw')
      && new URLSearchParams(window.location.search).get('sw') === 'off') return true;
  return false;
}

async function unregisterAppWorker(): Promise<void> {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    for (const reg of regs ?? []) {
      const url = reg.active?.scriptURL ?? reg.installing?.scriptURL ?? reg.waiting?.scriptURL ?? '';
      if (url.endsWith('/sw.js')) await reg.unregister();
    }
  } catch {
    /* nothing to clean up */
  }
}

let started = false;

export function registerAppServiceWorker(): void {
  if (started) return;
  started = true;

  if (isRefusedContext()) {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) void unregisterAppWorker();
    return;
  }

  void import('virtual:pwa-register')
    .then(({ registerSW }) => {
      applyUpdate = registerSW({
        immediate: true,
        onNeedRefresh() {
          needRefresh = true;
          listeners.forEach((fn) => fn());
        },
      });
    })
    .catch(() => {
      /* offline shell simply stays unavailable */
    });
}