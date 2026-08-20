# Tier C, Step 1 — App-shell service worker (honesty, not capability)

Goal: a clinician in a dead zone sees a legible "you are offline" app instead of a white screen. No data caching, no outbox, no background sync. One turn.

## What gets built

1. **Generated, versioned worker** — `vite-plugin-pwa` in `generateSW` mode emitting `/sw.js`. Only the app shell and same-origin hashed build assets are precached. Nothing else.
2. **Guarded registration wrapper** — one module, the only registrar. Refuses to register in dev, inside an iframe, on Lovable preview hosts, and when the URL carries `?sw=off` (kill switch, which also unregisters). `injectRegister: null`, `devOptions.enabled: false`.
3. **Never-cache list, written as self-contained regex literals** — every runtime-caching `urlPattern` is a standalone `RegExp` literal so it survives Workbox stringification. No shared arrays, no helper functions, no closure variables inside a `urlPattern`. Denied paths: `/api/*`, `/lovable/*`, server-function calls (`/_serverFn/*`), the Supabase origin, `/auth`, `/kiosk`, `/~oauth`, and all share routes: `/p`, `/b`, `/book`, `/estimate`, `/report`, `/journey`, `/phase`, `/snap`, `/v`. A revoked share link can never replay from cache because those paths are excluded from both the precache manifest and the navigation fallback, so the worker does not answer them at all — the request goes to network or fails.
4. **HTML: network-first with shell fallback** — SSR HTML is always fetched from the network first, so a signed-in user always gets fresh server-rendered markup and per-user data never lands in a cache bucket. Only when the network fails does the worker serve the precached shell document, which boots the client router and renders the offline banner. Because the shell is the unauthenticated skeleton, a fallback render shows chrome plus the offline state, never another user's SSR payload.
5. **No silent swap** — `registerType` update flow with `skipWaiting: false`; a waiting worker surfaces a small "A new version is available — Reload" prompt. Nothing changes under a clinician mid-form.
6. **Offline banner** — reuse the existing `useConnectionStatus` probe (already verified-probe based) and the existing `ConnectionPill`; extend it to a persistent, non-blocking offline strip while offline, since offline is now a supported state rather than a transient blip.
7. **Mutating buttons refuse offline** — `SubmitButton` gains an offline check in the same place the view-as read-only refusal already lives, so all call sites inherit it: `notPermitted` with reason "You're offline — this change can't be saved until you're back online." No queuing implied, because there is no outbox yet.
8. **Build guard (part of this turn)** — `scripts/lint-service-worker.mjs` runs after build and asserts against the emitted `dist` worker: (a) every expected deny pattern is present as a literal regex source string; (b) the file contains no reference to a build-time identifier such as `NEVER_CACHE`; (c) no `urlPattern` is a stringified function body referencing a free variable; (d) HTML routing is `NetworkFirst`. Added to the `build` and `lint` scripts, failing the build on violation.

## Verification, stated as mechanism

- **Guard passes because** the patterns are asserted as literal text in the emitted bytes — the exact failure mode of the previous attempt (an array that existed at build time and not at runtime) is what check (b) forbids by name.
- **Share links do not replay because** the worker has no route matching them: shown by grepping the emitted worker for the deny sources plus a runtime check that `caches.keys()` holds only the precache bucket and that no share URL appears in `cache.keys()` after visiting one.
- **Offline test uses a socket-destroying proxy**, not devtools offline mode: the app is loaded through a local proxy which is then killed, because devtools emulated offline does not apply to worker-initiated fetches and would prove nothing. Expected observation: shell renders, offline strip visible, submit buttons locked with the reason, no white screen.
- **Update prompt proven** by building twice with a changed asset and observing a waiting worker plus the reload prompt, with the old worker still controlling the page.
- **Parity/guards**: existing guards (uncapped-queries 243, soft-delete, schema-drift) must remain unchanged; no SQL and no data changes in this turn.

## Explicit non-goals

No API/data caching, no IndexedDB outbox, no background sync, no offline reads of "my work" — those are later Tier C/A steps in `docs/local-first.md`. Offline behaviour exists only in the published app, not in the Lovable editor preview.
