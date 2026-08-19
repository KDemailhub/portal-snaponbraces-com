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

## Offline: combine A and C — yes, and that is the right answer

A and C are not rival options; they are the two halves of one design. C is the read half
(the app opens and shows what you last saw), A is the write half (a short allow-list of
safe actions queue and replay). Together they give you "works in a room with no signal"
without B's danger, because no permission decision and no money document moves off the
server. B stays off the table: an offline client cannot evaluate RLS and cannot hold a
database lock, and mirroring a slice of the database would mean re-implementing the access
model client-side — in a system whose access rules changed several times this month.

What already exists here, verified, so we extend it rather than build beside it:

- `public/manifest.json` with icons, shortcuts and standalone display, linked from
  `__root.tsx` — the app is already installable. There is no service worker yet, so it
  installs but does not open offline.
- `src/hooks/useConnectionStatus.tsx` — probe-confirmed online/offline signal, already
  hardened against false "offline" states.
- `src/lib/capture-offline.ts` + `CaptureQueueBadge.tsx` — a working IndexedDB queue that
  replays through the normal save path and shows "N waiting to upload". This is the
  pattern to generalise, not to duplicate.
- `src/hooks/useDraftAutosave.ts` and `src/lib/prefetch.ts` — draft and prefetch behaviour
  that gets considerably more useful once reads are cached.

### The combined shape, in three tiers

**Tier C — read offline (all users).** A versioned service worker caches the app shell and
static assets so the app boots with no network. On top of that, a small explicit set of
"my work" queries is persisted per user: my inbox, my projects list, recently-viewed
project detail, today's and this week's appointments. Every cached surface is stamped
"as of <time>" so nobody mistakes it for live truth. Nothing cross-tenant, no staff or
entity directories, no money documents.

**Tier A — write offline (short allow-list).** Append-only, low-conflict actions only:
quick capture (built), clinical notes and findings, photo/scan uploads, appointment status
ticks, production stage moves, and messages. Each queues with a client-generated
idempotency key, replays through the same server path the online flow uses — so RLS stays
the referee — and only leaves the queue once the server confirms.

**Tier "online only" — deliberately blocked offline.** Invoices, receipts, credit notes,
lot voiding; provisioning, assignments, roles, modules, Circles; restore and exports;
impersonation. Offline, these controls disable with a plain reason — "Needs a connection:
money and access changes are never queued" — instead of failing silently.

### Implications, risks, mitigations

- *A cached page read as current* → "as of" stamp on every cached surface, a stale banner
  past a threshold, and money/access surfaces never cached at all.
- *Revoked access still visible on a device* → cache keyed per user, cleared on sign-out
  and on any role/assignment/Circle change; nothing cross-tenant stored; reconnect always
  revalidates.
- *Silent write loss* → outbox survives reload, deletes only on confirmation, shows a
  pending count, and parks permanent rejections in a visible "needs attention" tray with
  the server's own reason.
- *Duplicate documents on replay* → idempotency key per queued action enforced
  server-side, matching the advisory-lock discipline already used on receipts, plus the
  existing `useSubmitGuard`.
- *Conflicts* → the allow-list is append-only by construction; no offline edit of a row
  another person may be editing.
- *A stale service worker serving old code* → versioned cache, skip-waiting on deploy, and
  an "update available — reload" prompt.
- *Storage pressure on a phone* → bounded cache (recent N projects, size cap, oldest-first
  eviction); blobs live in the outbox only until replayed.
- *A quiet access regression while this lands* → existing guards plus a parity snapshot
  around any turn that touches access.

Benefit, concretely: chairside and lab-floor staff stop losing work when signal drops, the
app opens instantly from the home screen, and every screen feels faster because reads come
from cache first.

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
6. **Tier C foundation** — versioned service worker (shell and static assets only, never
   `/lovable/*`, `/api/*` or authenticated data responses), update prompt, and the offline
   banner wired to the existing `useConnectionStatus`. Proof: airplane mode, app still opens.
7. **Tier C read cache** — persist the explicit "my work" query set per user, with "as of"
   stamps, stale banners, and cache teardown on sign-out and on any access change. Proof:
   offline, inbox and a recent project still render, correctly stamped.
8. **Tier A outbox** — generalise `capture-offline.ts` into one durable queue with
   idempotency keys, retry/backoff, pending count and a failed tray; migrate the existing
   capture queue onto it rather than leaving two queues.
9. **Tier A allow-list, one surface per turn** — notes and findings, then photos, then
   appointment status and stage moves. Each proved by writing offline, reconnecting, and
   confirming exactly one row landed. In the same turns, online-only controls disable with
   a stated reason.
10. **Close the dormant notification templates and reaction rules**, so the system stops
   looking more automated than it is.
11. **Resolve the six unattributed procedures**, then rate cards become safe to activate.
12. **Remove the test world** when you are done using it internally, and re-run the
    stranded-login and scoping checks.
13. Reserve for fallout.

Tier A step 9 is the only part that scales with surfaces, so it is where you stop when
credits run low — Tiers C plus quick capture already deliver most of the daily benefit.
That is roughly 4 turns here and 9 there, leaving slack in both.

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
- Service worker excludes `/lovable/*`, `/api/*` and any authenticated data response;
  shell and static assets only, versioned cache with an explicit update prompt.
- The read cache is TanStack Query persistence keyed by user id, not a mirrored database —
  no client-side permission evaluation anywhere.
- Idempotency: client-generated UUID per queued action, enforced server-side by a unique
  constraint or advisory lock, matching the receipt path already in place.
- Any turn touching access takes a parity snapshot before and after and aborts on any
  `false → true` cell.
