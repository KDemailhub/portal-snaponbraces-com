# Local-first / offline design — the CORRECTED spec

Status: Tier C BUILT and verified (service worker app shell, allow-listed snapshots,
access-fingerprint teardown, tri-state connection sensor, sign-in warm-up). Tier A outbox
remains unbuilt. What exists today is listed under "Already built".

> **Scope statement, plainly.** After Tier C steps 1-3, offline gives READ-ONLY access to a
> small set of surfaces — warmed automatically at sign-in (inbox, project list, this and
> next week's appointments, and the project details of patients scheduled today/tomorrow).
> No writes are possible offline until Tier A. Anyone expecting to work offline today will
> be disappointed, and that is scope, not a defect.

> **Read this warning first.** An earlier implementation of this design (in the archived
> `portal1sb` workspace) shipped and then had to be corrected eight times, each correction
> found through a live defect rather than review. Those eight corrections are recorded in
> section 5 and are **binding requirements, not advice**. Building the "clean" version of
> this spec re-creates all eight defects. The corrections were supplied by the project
> owner and are reproduced verbatim in intent; where this document expands them, the
> expansion is marked as such.

---

## 1. The chosen shape: Tier C + Tier A (A+C combined)

Full bidirectional local-first ("Tier B") is rejected permanently. An offline client cannot
evaluate RLS and cannot hold a database lock, so mirroring a slice of the database would
mean re-implementing the access model client-side — in a system whose access rules have
changed repeatedly. The accepted design is two halves of one thing:

| Tier | What it does | Who gets it |
| --- | --- | --- |
| **C — read offline** | App shell + static assets cached by a generated service worker; a small explicit set of "my work" queries persisted per user | all users |
| **A — write offline** | A short allow-list of append-only actions queued in IndexedDB and replayed through the normal server path | all users, allow-listed actions only |
| **Online only** | Everything touching money, access, or bulk data | enforced by disabling the control with a stated reason |

### Tier C cached read set (exhaustive — do not extend without a decision)

- my inbox
- my projects list
- recently-viewed project detail (bounded: recent N, size cap, oldest-first eviction)
- today's and this week's appointments

Never cached: staff directory, entity/CRM directory, any money document, any admin surface,
anything cross-tenant. Every cached surface renders an "as of <time>" stamp, and a stale
banner past threshold.

### Tier A allow-list (exhaustive)

- quick capture (already built)
- clinical notes and clinical findings
- photo / scan uploads
- appointment status ticks
- production stage moves
- messages

All append-only. No offline edit of a row another person may be editing concurrently.

### Online-only list (blocked offline, with a visible reason)

Invoices, receipts, credit notes, credit-lot voiding; provisioning, assignments, roles,
modules, Circles; restore and exports; impersonation. Copy: *"Needs a connection: money and
access changes are never queued."*

---

## 2. The intents contract

Every offline write is an **intent**, not a row. An intent is:

```
id              uuid   client-generated, the idempotency key
supersedes      uuid   null, or the id of the intent this retry replaces
kind            text   must exist in the intent registry
owner_user_id   uuid   stamped at enqueue time, always
payload         jsonb  bounded (see correction 7)
state           text   pending | confirmed | rejected
retryable       bool   persisted column, never recomputed at render time
attempts        int
last_error      text
created_at      timestamptz
```

Lifecycle: `pending` → (`confirmed` and removed from the device) or (`rejected` and moved to
the rejected store, visible to its owner only).

Replay always goes through the *same* server function the online path uses. There is no
offline-only endpoint, and no client-side permission decision anywhere.

---

## 3. Already built (build on these, do not duplicate)

- `public/manifest.json` + head links in `src/routes/__root.tsx` — the app is installable.
  There is no service worker yet, so it installs but does not open offline.
- `src/hooks/useConnectionStatus.tsx` — probe-confirmed online/offline signal, already
  hardened against false "offline" states from preview iframes, VPNs and captive portals.
- `src/lib/capture-offline.ts` + `src/components/quick-capture/CaptureQueueBadge.tsx` — a
  working IndexedDB queue that replays through the normal save path and shows
  "N waiting to upload". This is the pattern to generalise; the capture queue must be
  **migrated onto** the general outbox, not left running alongside it.
- `src/hooks/useDraftAutosave.ts`, `src/lib/prefetch.ts` — become materially more useful
  once Tier C reads are cached.

Note the gap the current capture queue has relative to section 5: it has no
`owner_user_id`, no `supersedes`, no persisted `retryable`, no payload cap, and it deletes
on a bare insert success rather than a verified read-back. Migrating it onto the outbox is
what closes those.

---

## 4. Service worker rules

Generated with `vite-plugin-pwa` (`generateSW`). Never hand-written.

- Registration only from one guarded wrapper module; refuses in dev, in an iframe, and on
  any Lovable preview host; supports `?sw=off` to unregister.
- `injectRegister: null`, `devOptions.enabled: false`, `registerType: "autoUpdate"`,
  worker served at `/sw.js`.
- HTML navigations: `NetworkFirst`. Never cache-first.
- `CacheFirst` only for same-origin hashed build assets.
- **Never cached, must be excluded explicitly:** `/lovable/*`, `/api/*`, `/_serverFn/*`,
  the Supabase origin, `/~oauth`, and every public share-link route
  (`/p/*`, `/phase/*`, `/journey/*`, `/report/*`, `/b/*`, `/book/*`, `/estimate/*`,
  `/snap/*`, `/v/*`, `/kiosk`).
- Versioned cache, skip-waiting on deploy, explicit "update available — reload" prompt.

### Build guard (fourth guard — required)

The service worker is code we do not write and do not review, and it can fail silently at
runtime with nothing failing at build. This has already happened once: a stringified
`urlPattern` referenced a build-time array that did not exist at runtime, the never-cache
matcher threw, and API plus share-link traffic fell through the worker entirely — which
made a "nothing is cached" check pass **for the wrong reason**.

`scripts/lint-service-worker.mjs` must therefore, against the *emitted* `dist/sw.js`:

1. assert the file exists and is non-empty;
2. assert every never-cache pattern above appears in the emitted worker;
3. assert no `urlPattern` references an identifier that is not defined inside the emitted
   worker (this is the exact defect above);
4. assert navigation handling is `NetworkFirst` and no HTML route uses `CacheFirst`;
5. fail the build on any miss, with a baseline that cannot be raised without an explicit
   `--allow-regression --reason "..."` flag, matching the other guards.

A runtime smoke check ("nothing cached") is not a substitute: it passes when the matcher
throws.

---

## 5. THE EIGHT CORRECTIONS — binding

These are the defects the earlier implementation shipped. Each is a requirement.

1. **Rejected store needs `owner_user_id` stamping and per-user filtering.** Without it, one
   user's rejected intents appear in another user's tray on a shared device, and a rejected
   payload leaks content across accounts.
2. **A retry mints a NEW id with `supersedes`, never reuses the burned id.** Reusing the id
   collides with the server-side idempotency record from the failed attempt, so the retry is
   silently discarded as a duplicate and the work is lost with no error.
3. **An unconfirmed write returns `pending`, not `rejected`.** Timeout, offline, or an
   ambiguous response means *unknown*, not failed. Marking it rejected either loses a write
   that actually landed or produces a duplicate when the user retries.
4. **Read-back verifies `patient_id` and `created_by`, not mere existence.** "A row exists"
   is not proof the *intended* row landed — the earlier version confirmed against existence
   and confirmed writes that had attached to the wrong project.
5. **Intent finalisation is a `SECURITY DEFINER` RPC; direct `UPDATE` on the intent table is
   restricted to `service_role`.** If clients can update state, a client can mark its own
   rejected intent confirmed, and the queue stops being a record of truth.
6. **`retryable` is persisted as a column.** Deriving it at render time from the last error
   string means the tray's buttons change behaviour between reloads and after a code change.
7. **Payload byte cap and batch cap, both enforced.** No cap means one oversized capture
   blocks the queue head forever (the existing capture flush stops on first failure) and a
   large batch times out as a unit, so nothing ever drains.
8. **The intent registry carries REQUIRED columns, not only allowed ones.** An allow-list
   alone accepts an intent missing a mandatory field; it then fails server-side on every
   replay and lands in the rejected store as a permanent, unfixable item.

---

## 6. Risks and mitigations (summary)

| Risk | Mitigation |
| --- | --- |
| Cached page read as current | "as of" stamp everywhere; stale banner; money/access never cached |
| Revoked access still on device | cache keyed per user; cleared on sign-out and on any role/assignment/Circle change; reconnect always revalidates |
| Silent write loss | outbox survives reload; deletes only on verified read-back (correction 4); pending count in header; rejects visible with the server's reason |
| Duplicate documents | idempotency key per intent, enforced server-side; corrections 2 and 3 |
| Conflicts | allow-list append-only by construction |
| Stale worker serving old code | versioned cache, skip-waiting, update prompt, guard in §4 |
| Phone storage pressure | bounded read cache; blobs live in the outbox only until replayed |
| Quiet access regression during the build | existing guards plus a parity snapshot around any turn touching access |

---

## 7. Build order

1. Tier C foundation — service worker + guard (§4) + update prompt + offline banner wired to
   `useConnectionStatus`. Proof: airplane mode, app still opens.
2. Tier C read cache — the exhaustive set in §1, with "as of" stamps and teardown rules.
3. Tier A outbox — intents table + registry + finalisation RPC, all eight corrections in the
   first cut, capture queue migrated onto it.
4. Tier A allow-list, one surface per turn. Each proved by writing offline, reconnecting, and
   confirming exactly one row landed with the right `patient_id`.

Stop point if credits run short: after step 2 plus the existing capture queue. That already
delivers most of the daily benefit.

## Tier C step 1 — app-shell service worker (built)

Generated with `vite-plugin-pwa` in `generateSW` mode; `src/lib/sw-register.ts` is
the only registrar. What ships:

- Precache: hashed build assets from `dist/client` plus one `additionalManifestEntries`
  entry for `/`, fetched by the worker at install time. The worker has no access to
  the localStorage session, so that cached document is always the *unauthenticated*
  server render — a shared operatory machine cannot replay another clinician's SSR
  payload.
- `navigateFallback` is explicitly `null`. vite-plugin-pwa defaults it to
  `index.html`, which does not exist in an SSR build; `createHandlerBoundToURL`
  would throw during install and the whole worker would fail. It is also
  registered *before* runtime routes, which would have made HTML cache-first.
- HTML navigations: `NetworkFirst` (`inkd-html-v1`, 5s timeout). Never cached:
  `/api/*`, `/lovable/*`, `/_serverFn/*`, `/~oauth`, `/auth`, `/kiosk` and every
  share route (`/p /b /book /estimate /report /journey /phase /snap /v`) — a
  revoked link can never replay from cache.
- Updates: `registerType: "prompt"`, `skipWaiting: false`. New code takes over only
  when the clinician clicks Reload in `ServiceWorkerUpdatePrompt`.
- Guard #6 `scripts/lint-service-worker.mjs` runs after `vite build` and asserts
  against the emitted bytes: (a) worker exists, (b) no build-time identifier
  survives in a pattern, (c) no undeclared identifier referenced from any pattern,
  (d) every deny fragment present, (e) HTML is NetworkFirst,
  (f) worker is emitted into the served `dist/client` dir with a precached `/`,
  (g) no NavigationRoute bound to a URL absent from the precache manifest.

### Known limits of step 1

- **No data caching and no outbox.** Offline, the shell opens and previously
  visited routes render from `inkd-html-v1`; a route never visited on that device
  still fails. Data comes from the network only.
- **Mutations are refused offline.** `SubmitButton` sets `notPermitted` with
  "You're offline — this change can't be saved until you're back online."
  **This copy becomes false when the Tier A outbox lands (step 4)** and must be
  re-worded then to "saved on this device and sent when you reconnect", with the
  refusal narrowed to intents that are not queueable.
- **Offline detection lags.** `useConnectionStatus` declares offline only after two
  consecutive failed probes at a 20s interval, so the worker may already be
  serving from cache up to ~40s before the strip appears. Step 2 (SW as sensor)
  closes this by having the worker report a cache-fallback to the page.

---

## Tier C step 2 — offline read cache (built)

Read-only device snapshots of a **narrow allow-list** of "my work" surfaces, so
those screens render something when the network is gone. No outbox, no merge, no
writes. Everything is per-user and per-access-shape.

### What is cached (the allow-list — `src/lib/offline-cache-registry.ts`)

| kind | param | cap | contents |
|---|---|---|---|
| `inbox` | `limit-N` | 1 | `get_my_inbox()` rows |
| `projects-list` | `mine` | 1 | the caller's RLS-scoped projects + phases + plans |
| `project-detail` | patient id | 10 (LRU) | patient row, phases, plans, plan sections, remarks, tasks |
| `appointments-week` | week start | 3 | the plain week view: appointments, patient names, provider names |

Anything not in that table is **offline-invisible by default**. Money documents
(invoices, receipts, credit notes, estimates, expenses, ledgers), audit logs,
the staff directory and CRM entities are excluded by rule, and Guard #7
(`scripts/lint-offline-cache.mjs`, wired into `npm run build`) fails the build if
a call site uses a kind that is not declared, uses a computed kind, or if a kind
name contains a forbidden term. Calendar searches and custom ranges are never
persisted.

Every cached render carries `AsOfStamp`: *"Offline copy — shown as of
DD/MM/YYYY HH:mm. It may have changed since."* On project detail it also says
that billing, assets and history are not on the device.

### Teardown on access change — proven, with its limit stated

Each snapshot stores the writer's **access fingerprint**: SHA-256 over the
caller's roles + `user_assignments` (type/value/expiry) + `circle_members` rows.

- Boot, and every realtime event on `user_roles`, `user_assignments` or
  `circle_members` for this user, recomputes the fingerprint from the server. Any
  difference **wipes the whole IndexedDB store** before a screen can replay it.
- A read whose stored fingerprint differs from the current one is refused and the
  row is evicted, so a crash between "pointer updated" and "store wiped" still
  fails safe.
- Sign-out wipes the store and forgets the pointer, before the Supabase call, so
  a failed network sign-out still leaves nothing behind.
- A different login on the same device wipes the previous owner's snapshots.
- Nothing is persisted before a fingerprint exists.

Proof: `src/lib/offline-cache.test.ts` asserts against the raw IndexedDB store
(not a hook return value) that removing an assignment, removing a Circle
membership, or changing a role leaves **zero** rows. Mutation-checked: with the
`clearOfflineCache()` call removed from `revalidateAccessFingerprint`, exactly
those three tests fail; restored, all ten pass.

**The limit, stated plainly.** The signal is client-side. It fires when the tab
is open, or at next boot **while online**. A clinician whose access is revoked
while their laptop is shut keeps the last snapshot readable until that device
next reaches the network — at which point boot revalidation wipes it before
render. There is no server-side push to a powered-off device; that is the
residual risk of any device cache, and it is the reason the allow-list is narrow
and excludes money documents. Anyone needing a harder guarantee must not enable
offline reads for that role.

### Deleted or archived projects — intended behaviour

- **Server says the project is gone** (row missing on a successful read): the
  project-detail snapshot is evicted immediately and the user is returned to the
  list. Deletion therefore propagates on the next online visit.
- **Server says the project is archived** (`archived_at` set): it remains
  viewable online, but the snapshot is evicted and no new snapshot is written, so
  it stops being offline-readable from that point.
- **Offline**: a project deleted or archived server-side **still renders from the
  device copy**, and the `as of` stamp is the only signal. There is no
  offline tombstone; a device that never reconnects never learns. Reconnect
  revalidation is the eviction mechanism.
- The projects list snapshot is rewritten wholesale on each successful load, so a
  removed project drops out of the list at the first successful online load.

### Not changed in step 2

Writes still refuse offline (`SubmitButton` shows the offline reason); the
~40s worst-case lag before the offline strip appears stands until the sensor
work. Neither is bundled into this step.
