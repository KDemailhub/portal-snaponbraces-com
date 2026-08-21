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

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/**
 * Tier C step 1 — app-shell service worker only. No data caching, no outbox.
 *
 * EVERY `urlPattern` below MUST be a self-contained RegExp literal. Workbox
 * stringifies these functions/patterns into the emitted worker, so anything
 * referencing a build-time identifier (an array of paths, a helper) becomes a
 * ReferenceError at runtime and the worker silently stops matching — which is
 * exactly how API and share-link traffic once bypassed the worker while a
 * "nothing is cached" check passed for the wrong reason.
 * `scripts/lint-service-worker.mjs` enforces this against the emitted bytes.
 */
const NEVER_CACHE = [/^\/api\//];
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
      // HTML navigations: network-first, cached shell only as a fallback.
      {
        urlPattern: /^https?:\/\/[^/]+\/(?!api\/|lovable\/|_serverFn\/|~oauth|auth|kiosk|p\/|b\/|book\/|estimate\/|report\/|journey\/|phase\/|snap\/|v\/).*$/,
        handler: "NetworkFirst",
        method: "GET",
        options: {
          cacheName: "inkd-html-v1",
          networkTimeoutSeconds: 5,
          expiration: { maxEntries: 20, maxAgeSeconds: 86400 },
          matchOptions: { ignoreVary: true },
        },
      },
      // Same-origin hashed build assets.
      {
        urlPattern: (({ url }: { url: URL }) => !NEVER_CACHE.some((r) => r.test(url.pathname))) as unknown as RegExp,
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
  plugins: [mcpPlugin(), pwaPlugin],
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
