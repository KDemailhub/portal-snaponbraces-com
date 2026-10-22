// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/tanstack/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/**
 * Tier C step 1 — app-shell service worker. Tier C step 3 adds the CONNECTION
 * SENSOR: the worker is the only party that sees what actually happened to a
 * request, so it postMessages `CONNECTION_SIGNAL` to every client on fallback,
 * failure, timeout and recovery. The page's own probe is a fallback for the
 * unserviced case only (dev, preview, first load).
 *
 * EVERY `urlPattern` below MUST be a self-contained RegExp literal. Workbox
 * stringifies these functions/patterns into the emitted worker, so anything
 * referencing a build-time identifier (an array of paths, a helper) becomes a
 * ReferenceError at runtime and the worker silently stops matching — which is
 * exactly how API and share-link traffic once bypassed the worker while a
 * "nothing is cached" check passed for the wrong reason.
 * `scripts/lint-service-worker.mjs` enforces this against the emitted bytes.
 */
const pwaPlugin = VitePWA({
  strategies: "generateSW",
  registerType: "prompt", // no silent swap mid-session
  injectRegister: null, // src/lib/sw-register.ts is the ONLY registrar
  devOptions: { enabled: false },
  filename: "sw.js",
  manifest: false, // public/manifest.json is hand-maintained
  // The client bundle (what the browser actually gets served) is dist/client.
  // Emitting into dist/ instead produced "client/assets/..." precache URLs and a
  // worker that was never served at /sw.js.
  outDir: "dist/client",
  workbox: {
    // App shell + hashed build assets only.
    globDirectory: "dist/client",
    globPatterns: ["**/*.{js,css,ico,png,svg,woff2}"],
    skipWaiting: false,
    clientsClaim: false,
    cleanupOutdatedCaches: true,
    // SSR means there is no index.html to glob. This entry makes the worker
    // FETCH "/" at install time and precache it, giving a cold offline launch a
    // real shell document. It is fetched by the worker, which has no access to
    // the localStorage-held session, so the cached document is always the
    // unauthenticated server render — a shared operatory machine can never
    // replay another clinician's SSR payload.
    additionalManifestEntries: [{ url: "/", revision: `shell-${Date.now()}` }],
    ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^source$/],
    // vite-plugin-pwa defaults navigateFallback to "index.html", which does not
    // exist in an SSR build: createHandlerBoundToURL would throw during install
    // and the whole worker would fail to activate. Explicitly off.
    navigateFallback: null as unknown as undefined,
    // No navigateFallback: Workbox registers that route FIRST and serves it from
    // the precache, which would make every HTML navigation cache-first and hide
    // fresh server-rendered markup. Navigations go through the NetworkFirst
    // route below instead.
    runtimeCaching: [
      // The CONNECTION SENSOR probe. NetworkOnly, so the worker can NEVER answer
      // it from cache — a probe that a cache can satisfy is not a probe. The
      // worker observes the real outcome and tells every client immediately,
      // instead of the page inferring it two 20s ticks later.
      {
        urlPattern: /^https?:\/\/[^/]+\/api\/public\/ping(?:\?.*)?$/,
        handler: "NetworkOnly",
        method: "GET",
        options: {
          // NO networkTimeoutSeconds here: workbox-build only permits it on
          // NetworkFirst. The probe's own AbortController (4s, see
          // useConnectionStatus) makes the fetch reject, which surfaces to this
          // plugin as an error — so a HUNG probe is observed, not just a dead one.
          plugins: [
            {
              // Self-contained on purpose: Workbox stringifies these bodies into
              // the emitted worker, so they may not reference ANY build-time
              // identifier. See scripts/lint-service-worker.mjs check (c).
              fetchDidSucceed: async ({ response }) => {
                const cs = await (self as any).clients.matchAll({ type: "window", includeUncontrolled: true });
                for (const c of cs) c.postMessage({ type: "CONNECTION_SIGNAL", state: "online", reason: "probe-ok", at: Date.now() });
                return response;
              },
              handlerDidError: async () => {
                const cs = await (self as any).clients.matchAll({ type: "window", includeUncontrolled: true });
                for (const c of cs) c.postMessage({ type: "CONNECTION_SIGNAL", state: "offline", reason: "probe-failed", at: Date.now() });
                return undefined;
              },
            },
          ],
        },
      },
      // HTML navigations: network-first, cached shell only as a fallback.
      // `handlerDidError` is the moment the fallback happens — the sensor fires
      // there, on the FIRST event, so the offline strip appears with the shell
      // rather than up to 40s after it.
      {
        urlPattern: /^https?:\/\/[^/]+\/(?!api\/|lovable\/|_serverFn\/|~oauth|auth|kiosk|p\/|b\/|book\/|estimate\/|report\/|journey\/|phase\/|snap\/|pv\/|v\/).*$/,
        handler: "NetworkFirst",
        method: "GET",
        options: {
          cacheName: "inkd-html-v1",
          networkTimeoutSeconds: 4,
          expiration: { maxEntries: 20, maxAgeSeconds: 86400 },
          matchOptions: { ignoreVary: true },
          plugins: [
            {
              fetchDidSucceed: async ({ response }) => {
                const cs = await (self as any).clients.matchAll({ type: "window", includeUncontrolled: true });
                for (const c of cs) c.postMessage({ type: "CONNECTION_SIGNAL", state: "online", reason: "nav-ok", at: Date.now() });
                return response;
              },
              // FIRST evidence, instantly: the network fetch for a navigation
              // failed or blew the 4s timeout. Degraded, not offline — the client
              // escalates with a probe, which decides within ~4s.
              fetchDidFail: async () => {
                const cs = await (self as any).clients.matchAll({ type: "window", includeUncontrolled: true });
                for (const c of cs) c.postMessage({ type: "CONNECTION_SIGNAL", state: "degraded", reason: "nav-slow-or-failed", at: Date.now() });
              },
              // The actual fallback-to-cache moment. In NetworkFirst this only
              // happens when the network did not deliver, so it IS the offline
              // signal — and it fires at the same instant the cached shell is
              // handed to the page, which is the window step 1 left open.
              cachedResponseWillBeUsed: async ({ cachedResponse }) => {
                if (cachedResponse) {
                  const cs = await (self as any).clients.matchAll({ type: "window", includeUncontrolled: true });
                  for (const c of cs) c.postMessage({ type: "CONNECTION_SIGNAL", state: "offline", reason: "nav-fell-back-to-cache", at: Date.now() });
                }
                return cachedResponse;
              },
              handlerDidError: async () => {
                const cs = await (self as any).clients.matchAll({ type: "window", includeUncontrolled: true });
                for (const c of cs) c.postMessage({ type: "CONNECTION_SIGNAL", state: "offline", reason: "nav-fell-back-to-cache", at: Date.now() });
                return undefined;
              },
            },
          ],
        },
      },
      // Same-origin hashed build assets.
      {
        urlPattern: /\/assets\/[^/]+\.[0-9a-f]{6,}\.(?:js|css|woff2|png|svg)$/,
        handler: "CacheFirst",
        method: "GET",
        options: {
          cacheName: "inkd-assets-v1",
          expiration: { maxEntries: 200, maxAgeSeconds: 2592000 },
        },
      },
    ],
  },
});

export default defineConfig({
  plugins: [mcpPlugin(), pwaPlugin, {
    name: "server-email-environment",
    config: (_config, { mode }) => {
      // Server-only environment: never add these values to client defines.
      Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
    },
  }],
  vite: {
    resolve: {
      alias: {
        "entities/lib/decode.js": path.resolve(projectRoot, "node_modules/entities/lib/decode.js"),
        "entities/lib/encode.js": path.resolve(projectRoot, "node_modules/entities/lib/encode.js"),
        entities: path.resolve(projectRoot, "node_modules/entities"),
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
