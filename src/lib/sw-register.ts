/**
 * The ONE service-worker registrar (Tier C step 1).
 *
 * Registration is refused in every context where a worker would be actively
 * harmful (dev, the Lovable editor iframe, preview hosts) and `?sw=off` acts as
 * a kill switch that unregisters any worker already installed. In every refused
 * context we still unregister, so a machine that once had a worker is cleaned
 * up rather than left serving stale code.
 */
const SW_URL = "/sw.js";
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const UPDATE_CHECK_THROTTLE_MS = 30 * 1000;

function isRefusedContext(): boolean {
  if (!import.meta.env.PROD) return true;
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true; // cross-origin frame access threw — we are framed
  }
  const host = window.location.hostname;
  if (host.startsWith("id-preview--") || host.startsWith("preview--")) return true;
  if (host === "lovableproject.com" || host.endsWith(".lovableproject.com")) return true;
  if (host === "lovableproject-dev.com" || host.endsWith(".lovableproject-dev.com")) return true;
  if (host === "beta.lovable.dev" || host.endsWith(".beta.lovable.dev")) return true;
  if (new URLSearchParams(window.location.search).has("sw")) {
    return new URLSearchParams(window.location.search).get("sw") === "off";
  }
  return false;
}

async function unregisterAppWorkers(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.allSettled(
    regs
      .filter((r) => {
        const url = r.active?.scriptURL ?? r.installing?.scriptURL ?? r.waiting?.scriptURL ?? "";
        // Only ours. A messaging worker (FCM/OneSignal) must survive.
        return url.endsWith(SW_URL);
      })
      .map((r) => r.unregister()),
  );
}

export type SwUpdateListener = (reload: () => void) => void;

/**
 * Registers the worker. `onUpdateReady` fires when a NEW worker is installed and
 * waiting — we never `skipWaiting()` on our own, so the swap only happens when
 * the clinician chooses it.
 */
export async function registerAppServiceWorker(onUpdateReady?: SwUpdateListener): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

  if (isRefusedContext()) {
    await unregisterAppWorkers();
    return;
  }

  try {
    const reg = await navigator.serviceWorker.register(SW_URL, {
      scope: "/",
      // Neither the worker nor its imported scripts may be satisfied by an
      // intermediary cache when checking whether a deployment is newer.
      updateViaCache: "none",
    });

    const notifiedWorkers = new WeakSet<ServiceWorker>();

    const notify = (waiting: ServiceWorker) => {
      if (notifiedWorkers.has(waiting)) return;
      notifiedWorkers.add(waiting);
      onUpdateReady?.(() => {
        // Activate on the user's command, then reload once it takes control.
        waiting.postMessage({ type: "SKIP_WAITING" });
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => window.location.reload(),
          { once: true },
        );
      });
    };

    const notifyIfWaiting = () => {
      if (reg.waiting && navigator.serviceWorker.controller) notify(reg.waiting);
    };

    notifyIfWaiting();

    reg.addEventListener("updatefound", () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          notify(installing);
        }
      });
    });

    let lastCheckAt = 0;
    let checkInFlight: Promise<void> | null = null;
    const checkForUpdate = (force = false) => {
      notifyIfWaiting();
      const now = Date.now();
      if (checkInFlight || (!force && now - lastCheckAt < UPDATE_CHECK_THROTTLE_MS)) return;
      lastCheckAt = now;
      checkInFlight = reg
        .update()
        .then(notifyIfWaiting)
        .catch(() => {})
        .finally(() => {
          checkInFlight = null;
        });
    };

    // Discover a deployment promptly instead of waiting for the old hourly
    // poll. Lifecycle checks cover installed apps that may stay open or asleep
    // for days; throttling prevents focus/visibility events from causing a burst.
    checkForUpdate(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") checkForUpdate();
    };
    const onPageShow = () => checkForUpdate();
    const onFocus = () => checkForUpdate();
    const onOnline = () => checkForUpdate(true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);

    // The browser only fetches the small worker script; five minutes bounds the
    // delay even when no lifecycle event occurs.
    setInterval(() => checkForUpdate(), UPDATE_CHECK_INTERVAL_MS);
  } catch (err) {
    console.warn("[sw] registration failed", err);
  }
}
