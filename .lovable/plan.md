# Where you are, and how to spend 5 + 15 credits

## Honest read of the current state

The application is published, the sender domain is configured in this workspace, and the
hard-risk work is closed: deny-by-default permissions, one shared definition of project
visibility, tenant-scoped CRM and staff directory, atomic provisioning, safe restore,
locked settled invoices, verified email delivery, and three build guards (schema drift,
uncapped queries, soft-delete).

Two corrections before we plan, because planning on false state is how the earlier
"completion reports" went wrong:

- `docs/PRODUCTION-STATUS.md` section 3 is stale. It still lists plan→estimate,
  procedure→invoice and soft-delete convention as open; all three were built and verified
  in later turns. Anything read off that section today is misleading.
- There is no `docs/local-first.md` in this workspace, even though project memory
  references a Tier A/B/C spec with eight outstanding corrections. The only offline code
  that actually exists is `src/lib/capture-offline.ts` — one IndexedDB queue for quick
  capture. There is no service worker, no app manifest, no general outbox, no sync engine.
  So "offline-first is integrated" is not a small finish; it is a new subsystem.

Genuinely still open: storage/binary backup (a bucket loss is unrecoverable), dormant
notification templates/reaction rules, six unattributed procedure records (which block
rate-card activation), and the retained test world.

## Offline-first: the options, plainly

The app is a relational, permission-heavy, multi-tenant clinical/lab system: RLS decides
who sees what, and money documents (invoices, receipts, credit lots) must be provably
correct. That shape makes full offline-first the most dangerous option available, because
an offline client cannot evaluate RLS and cannot hold a database lock.

**Option A — Offline-tolerant (recommended).** Read caching plus a durable write outbox
for a short, explicit list of low-risk actions: quick capture (already built), clinical
notes and findings, appointment status ticks, photo uploads, stage/kanban moves. Money,
provisioning, access changes and lot voiding stay strictly online. Every queued write
replays through the same server function the online path uses, so RLS is the referee, and
a rejected replay parks in a visible "needs attention" tray rather than silently vanishing.

**Option B — Full local-first with bidirectional sync.** Mirror a per-user slice of the
database locally and reconcile changes. Implication: you must reimplement your permission
model client-side to decide what to mirror, invent conflict resolution for every table,
and accept that a device holding stale rows is a data-leak surface if a user's access is
revoked while offline. For a system where access rules changed several times this month,
this is a permanent maintenance tax.

**Option C — Read-only offline.** Cache the shell and recently-viewed projects for
viewing; block writes when offline. Cheapest, safest, but does not help a clinician
working in a room with no signal.

### Risks, and what mitigates them

- *Silent data loss* — queued write never lands. Mitigate: outbox rows are only deleted
  after server confirmation, plus a visible pending/failed count in the header.
- *Stale permissions on device* — mitigate by never caching cross-tenant lists, expiring
  the cache on sign-out and on any role/assignment change, and gating replay through the
  authenticated server path.
- *Duplicate documents on replay* — mitigate with client-generated idempotency keys, the
  same discipline already used by `useSubmitGuard` and the advisory-lock receipt path.
- *Conflicts* — mitigate by keeping offline writes append-only (notes, photos, status
  events). Never allow offline edits to a row someone else may also edit.
- *A quiet regression while offline work is added* — mitigate with the existing guards and
  a parity snapshot around anything touching access.

Benefit, concretely: chairside and lab-floor staff stop losing work when signal drops, the
app installs to a phone home screen, and perceived speed improves because reads come from
cache first. That is real, and Option A buys most of it.

## Recommended sequence for 5 credits here, 15 after migration

Spend the remaining credits in this workspace only on things that must be true before a
move, then do the build work where the budget is.

### In this workspace (~4 turns, 1 held in reserve)

1. **Truth pass.** Rewrite `PRODUCTION-STATUS.md` section 3 from live SQL so the next
   workspace starts from facts, and write `docs/local-first.md` as the actual spec (tiers,
   allowed offline actions, idempotency rules, replay/failure UX).
2. **Storage backup.** The one remaining catastrophic gap: a manifest + export path for
   clinical binaries, so scans and signed PDFs survive a bucket loss.
3. **Migration readiness.** Capture a parity snapshot and an invariant baseline (RLS
   coverage, search_path coverage, locked-invoice count, reconciliation drift, guard
   baselines) so the same checks can be re-run after the move and diffed to zero.
4. Reserve.

### After migration, in the 15-credit workspace

5. **Re-verify after the move** — run the guards and self-tests, diff against the baseline
   from step 3, and re-provision the sender domain and queue last (email is the final step,
   as you said; nothing else depends on it).
6. **Offline foundation** — app manifest, service worker with a cache strategy that never
   caches authenticated data responses, install prompt, and an honest online/offline
   indicator.
7. **Generalise the outbox** — promote `capture-offline.ts` into one durable queue with
   idempotency keys, retry/backoff, and a pending/failed tray.
8. **Wire the allowed offline actions** — notes, findings, photos, appointment status,
   stage moves. One surface per turn, each proved by going offline, writing, coming back
   and confirming exactly one row landed.
9. **Close the dormant notification templates and reaction rules**, so the system stops
   looking more automated than it is.
10. **Resolve the six unattributed procedures**, then rate cards become safe to activate.
11. **Remove the test world** when you are done using it internally, and re-run the
    stranded-login and scoping checks.
12. Reserve for fallout.

That is roughly 4 here and 8 there, leaving genuine slack in both. Option B would roughly
triple the second half and I would advise against it for this system.

## Easy wins that improve daily work without new risk

These are presentation-and-wiring only, so they cannot create access or money defects:

- **A single "needs my attention" surface** built from work already in the database:
  unbilled procedures, unquoted plan options, stranded accounts, failed emails, pending
  outbox items. Every one of these registers exists; they are just in different places.
- **Consistent chip behaviour** — you already have the resolver; the win is that every
  chip everywhere either navigates or explains why it cannot.
- **Admin: one provisioning path**, with "projects visible" beside every person and the
  zero-grant confirmation — mostly built; the remaining work is removing the older
  read-only surfaces that still tempt people into the wrong flow.
- **Keyboard-first search across projects, people and documents**, which removes most
  navigation clicks for power users.
- **Print/export parity** so every money document prints identically from every surface.

Each is one turn or less, and none of them adds a redundant path — they consolidate paths
that already exist.

## Technical notes

- Offline writes go through existing `createServerFn` paths; no new anonymous endpoints,
  no client-side permission decisions.
- Service worker must exclude `/lovable/*`, `/api/*` and any authenticated data response
  from caching; cache the shell and static assets only.
- Idempotency: client-generated UUID per queued action, enforced server-side by a unique
  constraint or advisory lock, matching the receipt path already in place.
- Any turn touching access takes a parity snapshot before and after and aborts on any
  `false → true` cell.
