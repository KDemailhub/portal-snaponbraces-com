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
    const reg = await navigator.serviceWorker.register(SW_URL, { scope: "/" });

    const notify = (waiting: ServiceWorker) => {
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

    if (reg.waiting && navigator.serviceWorker.controller) notify(reg.waiting);

    reg.addEventListener("updatefound", () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          notify(installing);
        }
      });
    });

    // Cheap periodic check; the browser only fetches the worker script.
    setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000);
  } catch (err) {
    console.warn("[sw] registration failed", err);
  }
}
