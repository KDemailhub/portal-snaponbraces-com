# Tier C step 2 — cached reads for "my work"

Step 1 gave the app an offline shell: it opens without signal, but every panel inside it is
empty because data comes from the network only. Step 2 makes a short, named set of reads
survive an outage, and makes it obvious on screen that what you are looking at is a snapshot
rather than the live record.

No writes are queued in this turn. The offline refusal on mutating buttons stays exactly as
step 1 left it.

## What gets cached (exhaustive — nothing else)

- my inbox
- my projects list
- recently-viewed project detail, bounded to the most recent 10
- today's and this week's appointments

Never cached, and enforced by an allow-list rather than by a denylist: staff directory,
entity/CRM directory, any money document (invoices, receipts, credit notes, ledgers), any
admin surface, anything cross-tenant. A query that is not on the allow-list is dropped
before it is ever written to disk, so a new query added later is offline-invisible by
default instead of accidentally persisted.

## What the user sees

- Each cached surface carries an "as of 21/08/2026 11:40" line. Past 30 minutes it turns
  into an amber "Showing a saved copy from …" strip on that panel.
- A route with no cached copy shows a plain empty state: "This page needs a connection —
  it hasn't been saved on this device yet."
- Nothing changes visually while online other than the "as of" line.

## Safety rules

- The cache is keyed per signed-in user. Two clinicians on one operatory machine cannot
  read each other's snapshot.
- The store is wiped on sign-out, on user switch, and whenever the user's role, assignment
  or Circle membership changes (these already invalidate live queries; the same signal
  clears the persisted copy).
- Bounded: a byte cap on the whole store and a recent-N cap on project detail, oldest
  evicted first. Blobs are never persisted.
- Reconnect always revalidates — a cached copy is a first paint, never a final answer.

## Technical detail

- `@tanstack/react-query-persist-client` with an IndexedDB persister (async, so a large
  snapshot never blocks the main thread the way `localStorage` would). Persister is created
  in `src/router.tsx` alongside the existing `QueryClient`, and only in the browser.
- New `src/lib/offline-cache-keys.ts` holds the allow-list as a list of query-key prefixes
  plus the cap for each. `dehydrateOptions.shouldDehydrateQuery` returns true only for a
  prefix match; `persistQueryClient`'s buster string is `${userId}:${schemaVersion}` so a
  user switch or a shape change orphans the old store rather than reading it.
- The four surfaces are audited so their query keys actually match the registry. `useInbox`
  already uses `['inbox', userId, limit]`. The projects list, appointment week/day queries
  and project detail queries are checked and, where they use ad-hoc keys, moved onto
  factory functions exported from the registry — key shape only, no fetch-logic changes.
- "as of" comes from `dataUpdatedAt` on the query, rendered by one small
  `<AsOfStamp queryKey={…} />` component so the format is identical everywhere.
- Teardown lives next to the existing sign-out path and the existing role/assignment/Circle
  invalidation, calling `persister.removeClient()` plus `queryClient.clear()`.
- Guard #7, `scripts/lint-offline-cache.mjs`, run after build like the other five: asserts
  that every prefix in the registry is one of the four named surfaces, that no key matching
  a money/admin/directory pattern is allow-listed, and that `shouldDehydrateQuery` has no
  path that returns true without consulting the registry. Baseline cannot be relaxed
  without `--allow-regression --reason "…"`, matching guards 1-6.

## Verification

- Build the app, install the worker, visit inbox / projects / a project / this week's
  appointments, then cut the network at the socket (not devtools) and reload: those four
  render from cache with an "as of" stamp; a money route and the CRM directory render the
  needs-a-connection empty state.
- Prove the allow-list bites: temporarily allow-list an invoice query, confirm the guard
  fails naming the file and line, then revert.
- Prove per-user isolation: sign in as one test login, cache the inbox, sign out, sign in
  as a second, and show the store was cleared rather than read.
- Existing guards (uncapped 243, soft-delete 78, schema drift 0, sw-guard) all still pass,
  and no parity-relevant SQL is touched this turn.

## Known gap carried forward

The ~40s lag before the offline strip appears (two `useConnectionStatus` probes at 20s)
still stands. Closing it needs the worker to report a cache-fallback to the page, which is
the sensor work at the end of this step or the start of step 3 — it is not free, so it is
called out rather than silently bundled.
