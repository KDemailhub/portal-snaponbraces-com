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
 * Routes that must NEVER be served from cache.
 * Share links can be revoked server-side; a cached copy would keep replaying
 * content after revocation. API/server-function/MCP traffic is always live.
 */
const NEVER_CACHE = [
  /^\/api\//,
  /^\/_serverFn\//,
  /^\/\.mcp/,
  /^\/mcp/,
  /^\/lovable\//,
  /^\/p\//,
  /^\/b\//,
  /^\/estimate\//,
  /^\/report\//,
  /^\/journey\//,
  /^\/phase\//,
  /^\/snap\//,
  /^\/book\//,
  /^\/v\//,
  /^\/kiosk/,
  /^\/auth/,
  /^\/reset-password/,
];

/**
 * The same list as one SELF-CONTAINED regex literal.
 *
 * Workbox serialises a `urlPattern` function into the generated worker by
 * stringifying it, so the function body may NOT close over build-time values:
 * referencing `NEVER_CACHE` there emitted `NEVER_CACHE.some(...)` into sw.js
 * where that name does not exist, and the matcher threw a ReferenceError at
 * runtime — the route silently stopped matching, so API/share-link traffic was
 * neither routed as NetworkOnly nor covered by the worker's hard timeout.
 */
const NEVER_CACHE_RE = new RegExp(NEVER_CACHE.map((re) => re.source).join("|"));

export default defineConfig({
  plugins: [
    mcpPlugin(),
    VitePWA({
      strategies: "generateSW",
      // The wrapper in src/lib/pwa.ts is the ONLY registrar (it refuses to
      // register in dev, in the Lovable preview iframe, and on ?sw=off).
      injectRegister: null,
      registerType: "prompt",
      filename: "sw.js",
      // SSR build: the browser-served files live in dist/client, so the worker
      // must be emitted (and glob its precache) from there.
      outDir: "dist/client",
      // public/manifest.json is hand-maintained; the plugin must not emit one.
      manifest: false,
      devOptions: { enabled: false },
      workbox: {
        // Loaded before any Workbox route is registered, so the patched fetch
        // wraps every strategy: hard timeouts for uncacheable traffic plus the
        // failure/timeout reports the UI uses to trigger a verified probe.
        importScripts: ["/sw-sensor.js"],
        // Only the tiny always-needed files are precached; JS chunks are cached
        // at runtime as pages are visited, so installing stays fast.
        globPatterns: ["offline.html", "manifest.json", "favicon.ico", "icons/*.png", "**/*.css"],
        globIgnores: ["**/license-generator.html"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
        // SSR: there is no built index.html. Navigations are network-first at
        // runtime; this precached shell is only the last-resort offline page.
        navigateFallback: "/offline.html",
        navigateFallbackDenylist: NEVER_CACHE,
        runtimeCaching: [
          {
            // Connectivity probe + anything explicitly marked uncacheable.
            urlPattern: ({ url }) => url.searchParams.has("_p"),
            handler: "NetworkOnly",
          },
          {
            // Inlined literal, not a captured array — see NEVER_CACHE_RE above.
            urlPattern: new Function(
              "ctx",
              `const re = ${NEVER_CACHE_RE.toString()}; return !ctx.sameOrigin || re.test(ctx.url.pathname);`,
            ) as (ctx: { url: URL; sameOrigin: boolean }) => boolean,
            handler: "NetworkOnly",
          },
          {
            // Server-rendered HTML: always try the network first so a deploy is
            // picked up immediately; fall back to the last good copy offline.
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "html-shell",
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 7 },
            },
          },
          {
            // Content-hashed build output is immutable.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/assets/"),
            handler: "CacheFirst",
            options: {
              cacheName: "build-assets",
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: ({ url, sameOrigin, request }) =>
              sameOrigin && ["image", "font", "style", "script"].includes(request.destination),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "static-misc",
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 },
            },
          },
        ],
      },
    }),
  ],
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
