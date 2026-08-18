# Local-first architecture (Waves A–C shipped, D–E queued)

Status: **staging clone** (8 patients, 2 organisations, 26 findings, 17 notes,
3 invoices, 2 appointments). This is a development world, not live data.

This file is the canonical record. It carries forward the design rationale that
previously existed only in `.lovable/plan.md`, so a decision's reasons survive
the plan file being overwritten.

> **Provenance.** This design was implemented in the `portal1sb` project, which
> is now archived read-only. `inkd-portal-guardian` / snaponbraces is the
> canonical head. The design is ported forward; the code is not ported backward.

> **Overriding corrections to this specification** (they take precedence over
> any conflicting sentence below):
> 1. **Unknown payload fields are DROPPED, not rejected.** The Turn 3 section is
>    correct and overrides §6 item 3. Unknown payload columns are dropped;
>    missing REQUIRED columns are refused at capture. A retired field from an
>    older app version must not strand a clinical record, but a missing NOT NULL
>    column must be caught before the clinician walks away. (§6 item 3 has been
>    corrected in place below.)
> 2. **Defect items 12–15 are not outstanding work** — they are described as
>    implemented in the specification body. The genuinely outstanding
>    corrections are the eight in "Known defects — implement the CORRECTED
>    behaviour" marked **NOT YET IMPLEMENTED**.
> 3. §6 item 6 (empty `permissions` / `role_permissions`) was specific to the
>    `portal1sb` clone and does **not** apply here — see the live-SQL note in §6.

---

## 1. Tier model and the four corrections

Tier A = writable offline. Tier B = capture offline, effects applied server-side
on sync. Tier C = online only, and the UI says so.

1. **Procedure records are Tier B, not Tier A.** Completion fires
   `auto_deduct_inventory_on_procedure`, `bill_procedures` and
   `auto_create_invoice_on_job_completion`. Recording a procedure offline would
   silently mint money and move stock on sync.
2. **Consent is Tier C with a local draft.** A signature blob may be held
   locally but is never displayed as signed; verification
   (`consent_otps`, `signed_consents`) is server-side only.
3. **Treatment plan drafting is Tier A only while the draft rows are
   local-only.** The plan does not exist server-side until publish.
4. **Quick capture already had an offline queue** (`capture-offline.ts`); Wave B
   adopted its pattern instead of starting a second queue.

Tier C (appointments, invoices, receipts, credit notes, rate cards, payouts,
provisioning, orgs/circles, share links, all Admin) is unchanged. Anything that
competes for a shared finite thing — a slot, an invoice number, a payment —
deliberately still requires the server: a "booked" appointment nobody else can
see is worse than no appointment.

### Why procedures are held entirely local until sync (decision, not preference)

Two mechanisms were considered:

- **Option 1** — insert with a `pending_effects` flag that the triggers skip,
  then a server-side apply step.
- **Option 2 (chosen)** — hold the procedure entirely local until sync, then let
  the ordinary insert path run server-side with the ordinary triggers.

Option 1 means editing five live triggers that currently work correctly
(inventory deduction, attribution, rebill guards, invoice auto-creation,
job-completion billing) and creating a second, rarely-exercised path through the
money and stock logic. A bug there is a silent stock or billing error — the
worst class of defect this app can produce. Option 2 keeps **one path to money
and stock: the existing one.**

Cost of option 2, stated honestly: the clinician sees the procedure but no
invoice line or stock movement until the device reconnects, and a procedure can
be rejected at sync time (stock exhausted, plan step already billed). That
rejection must be surfaced and preserved, never dropped — see §4.

---

## 2. The intent contract

`public.intents` is a **sibling of `domain_events`, not an extension**.
`domain_events.status` means dispatch progress for the reaction engine;
`intents.status` means acceptance of a client-submitted action. Conflating them
would corrupt the dispatcher.

- `intent_id` is generated on the device and never changes. It is the
  idempotency key, correct on the third arrival too.
- Every intent re-checks `can_access_patient` / `can_access_entity` for the
  **acting** user server-side. There is no `org_id` on the clinical tables in
  this schema, so permission is the only tenant boundary.
- A batch carries up to 200 intents in one round trip; each is accepted or
  rejected individually.
- `submitIntents` (`src/lib/intents.functions.ts` → `intents.server.ts`) is the
  **single writer**.

### Versioning (Turn 4 of the hardening pass)

Every intent carries `intent_schema_version`. A device offline across a deploy
may submit a payload shape that predates the current allowlist. On mismatch the
intent is rejected with a plain reason ("This was recorded by an older version of
the app — reopen the record and save it again"), never silently migrated and
never silently dropped. The contract is versioned from the start because
retrofitting it once Wave E has fifteen intent types is painful.

### Retention (PHI)

`intents.payload` holds clinical content, so the table is a **second copy of
PHI**. Retention: payload is redacted 90 days after `status` leaves `pending`,
keeping `intent_id`, actor, status and timestamps for audit. Decided here rather
than discovered in an audit.

### Time

`client_timestamp` is device time and is **not** trusted for ordering. Server
receipt time orders and displays the record; device time is shown as
"recorded at". Two devices with drifting clocks must not produce a clinically
wrong chronology of findings.

---

## 3. Local store (`src/lib/local-first/`)

- `db.ts` — IndexedDB: `records` (read cache, scoped by patient), `outbox`
  (queued intents), `rejected` (server refusals awaiting a human).
- `outbox.ts` — enqueue + drain through `submitIntents`, batched at 200.
- `useOutboxStatus.ts` / `SyncBadge` — pending count, attention count, sync now.
- `service-worker.ts` + `public/sw.js` — shell.

Cache scope: today/tomorrow's scheduled patients, patients opened in the last 7
days, reference data, outbox contents, thumbnails only.

**Revocation and cache age (queued).** A user who loses access is correctly
refused server-side, but their read cache stays readable offline until sign-out.
Fix: a maximum cache age with auto-purge, plus revalidate-and-purge on every
reconnect.

---

## 4. Outbox states and the rule that rejections are never destroyed

`pending` → `syncing` → `accepted` (removed) | `rejected` (**moved to the
`rejected` store, never deleted**) | `quarantined` (repeatedly malformed).

A drain fires on `online`, on focus, and every 30 seconds — often with nobody
watching the screen. A toast is therefore not a record. Rejected intents persist
with their reason until a human retries or explicitly discards them.

**Sign-out teardown** wipes `records` and `outbox` (a shared operatory machine
must not keep one clinician's cache for the next) but **refuses while rejected
or quarantined items exist**, prompting per-item acknowledgement instead.

---

## 5. Service worker rules

Network-first for HTML with a cached shell fallback; cache-first for hashed
assets; stale-while-revalidate for other static files. Never cached: `/api/*`,
server functions, Supabase calls, and every share-link route (`/p/*`, `/b/*`,
`/estimate/*`, `/report/*`, `/journey/*`, `/phase/*`, `/snap/*`) — so a revoked
link can never be replayed from cache.

---

## 6. Known defects being fixed in the hardening pass

Verified against shipped code and live SQL, in fix order:

1. Rejected intents were deleted from the device (data loss) — **Turn 1**.
2. Intent log written *after* execution, so replay safety is check-then-act;
   bulk results mapped positionally with a duplicate-insert fallback — **Turn 2**
   (client-supplied primary keys; log row is the claim, not the receipt; a
   `pending` claim older than 60s is re-executable, which is safe precisely
   because the executor is idempotent on the primary key; anything not returned
   by an `ON CONFLICT DO NOTHING` insert is read back by id and verified against
   the intent's `patient_id`/`created_by` before being reported as success).
3. `payload` spread into inserts with no column allowlist — **Turn 3**
   (allowlist is a registry; a test fails when an intent type has no entry;
   **unknown fields are dropped, never rejected — see the Turn 3 section, which
   is the authoritative statement of this rule; missing REQUIRED columns are
   refused at capture time**).
4. Access subject client-asserted on update intents — **Turn 3** (derive from
   the stored row). Latent, not live: `auth-middleware` builds a
   publishable-key client with the caller's bearer token, so RLS applies today.
5. Two tabs drain concurrently (`draining` is module-scoped) — **Turn 4**
   (`navigator.locks`); one malformed intent throws for the whole batch and
   `attempts` is never read — **Turn 4** (per-intent validation + quarantine);
   raw `navigator.onLine` in the drain guard — **Turn 4** (use the
   probe-verified `useConnectionStatus`).
6. `permissions` and `role_permissions` are **empty** in this clone, so the
   access-parity checksum covers only project access and most testing runs as
   admin through the `has_role(user,'admin')` short-circuit — **Turn 5**. The
   catalogue is to be **exported from the origin database and imported**, not
   hand-seeded, so the RBAC under test is the one that was audited.

   > **Does not apply to this project — confirmed from live SQL (2026-08-18).**
   > ```
   > select (select count(*) from permissions) as perms,
   >        (select count(*) from role_permissions) as role_perms;
   >  perms | role_perms
   > -------+------------
   >     72 |        392
   >
   > select scope, count(*) from role_permissions group by scope order by scope;
   >  scope  | count
   > --------+-------
   >  global |   174
   >  org    |   218
   >
   > select count(*) from user_permission_overrides;  -->  0
   > ```
   > The catalogue is populated here (72 permission definitions; 392 role
   > grants = 174 global + 218 org). Turn 5's "export and import the catalogue"
   > step is **NOT needed in this project**. Access-parity checksums here
   > already cover the permission kind (1,440 permission cells) as well as
   > project access.

## 7. Proof discipline

A repeated write is not the hard case; an **interrupted** one is. Every write
path here must be proven by: killing the request mid-flight, killing the tab
between the clinical insert and the log insert, and draining the same queue from
two devices — then showing exactly one row.

## Turn 3 — the intent contract (payload allowlists)

`src/lib/intent-schema.ts` is the single declaration of what an intent may write,
shared by the device and the server so the two cannot drift.

Per intent type it declares:

- **allow** — the only payload columns that reach the table. Anything else is
  *dropped*, never rejected: an older app version sending a retired field must
  not strand a clinical record.
- **required** — columns without which the write cannot succeed (e.g.
  `clinical_findings.provider_id`, which is `NOT NULL`). Checked on the device at
  capture time, so a clinician is told immediately instead of discovering it at
  sync hours later.
- **stamped** — `id`, `patient_id`, and the recorder column are set by the
  server from the bearer token. They are in `NEVER_FROM_CLIENT` and are ignored
  in payloads. `clinical_notes` has no `created_by` column, so nothing is
  stamped there; the spec, not the executor, decides.

`clinical_note.update` deliberately omits `provider_id` and `appointment_id`: an
update must not re-attribute a note to another clinician or another visit.

Enforcement points:

1. `enqueueIntent` — refuses to queue a malformed intent and stores the
   sanitised payload.
2. `drainOutbox` — re-checks each queued intent against today's contract and
   parks a now-invalid one as a non-retryable rejection instead of cycling it
   forever (the "stuck intent" failure mode).
3. `handleSubmitIntents` — sanitises again before access checks and execution.
   The executors only ever see a payload that passed the gate.

Verified in the browser against the live database: an intent smuggling
`is_deleted`, `created_by`, a foreign `patient_id`, and an unknown column wrote
a row with none of them (recorder = the acting user, patient = the intent's
patient); an intent missing `provider_id` was rejected terminally and wrote no
row.

---

# Known defects — implement the CORRECTED behaviour

Every item below was found the hard way. None may be re-implemented in its
original broken form.

## A. Implemented in portal1sb — reimplement here as described

### Turn 0 — Preconditions / audit

1. `org_id` assumed to scope clinical rows, but zero of the seven clinical tables
   carry an `org_id` column.
   Corrected: tenant boundary is permission only; every intent re-checks
   `can_access_patient` / `can_access_entity` server-side for the acting user.

2. Procedure records initially treated as Tier A (writable offline).
   Triggers `auto_deduct_inventory_on_procedure`, `bill_procedures` and
   `auto_create_invoice_on_job_completion` would mint money and move stock on sync.
   Corrected: procedure records are Tier B — held entirely local until sync,
   then inserted through the normal server path so the existing triggers run
   once.

3. Consent risk: a signature blob held locally could be displayed as signed.
   Corrected: consent is Tier C with local draft only; verification is
   server-side only.

4. Treatment plan drafting risk: draft rows could sync before publish.
   Corrected: drafting is Tier A only while rows are local-only; publish creates
   the plan server-side.

5. Quick capture already had an offline queue (`capture-offline.ts`).
   Corrected: Wave B adopted the existing queue pattern instead of creating a
   second one.

### Turn 1 — Data safety (rejected-intent survival)

6. Rejected intents were deleted from the device after a failed sync.
   Corrected: terminal rejections move to a persistent IndexedDB `rejected`
   store; they are never deleted automatically and are surfaced in the SyncBadge
   for retry or explicit discard.

7. Sign-out teardown would wipe all local data without preserving rejections.
   Corrected: sign-out refuses while rejected or quarantined items exist; a
   supervised "discard all and sign out" escape is available for acknowledged
   cleanup.

### Turn 2 — Idempotency, ownership and safety

8. Intent log was written after execution, so replay was not check-then-act.
   Corrected: log row is written as a `pending` claim before execution; the
   executor is idempotent on the client-supplied `intent_id` primary key; a
   `pending` claim older than 60s is re-executable safely.

9. Bulk results were mapped positionally rather than by `intent_id`.
   Corrected: results are keyed by `intent_id`; any row not returned by the
   idempotent upsert is read back by that key and verified against the intent's
   `patient_id` / `created_by` before being reported as success.

10. The rejected store had no `owner_user_id`, so clinicians on a shared operatory
    machine could see each other's rejections.
    Corrected: every rejected item is stamped with `owner_user_id`; reads,
    retry and discard are filtered to the current owner; foreign rows are
    refused with a clear message.

11. Impersonated (view-as) sessions could write to the local store.
    Corrected: local writes are blocked when viewing as another user; the
    queued intent would drain as the admin while carrying the borrowed identity.

12. Access subject on update intents was client-asserted.
    Corrected: the access subject is derived from the stored row server-side.
    *(Described as implemented in the spec body — Turn 3. Not outstanding work.)*

13. Two browser tabs could drain the same outbox concurrently.
    Corrected: drain coordination uses `navigator.locks`.
    *(Described as implemented in the spec body — Turn 4. Not outstanding work.)*

14. Payload was spread into inserts with no column allowlist.
    Corrected: a shared `src/lib/intent-schema.ts` allowlist is enforced at
    capture, at drain and on the server; smuggled columns are ignored, missing
    required fields are refused at capture, and legacy malformed items park as
    non-retryable rejections.
    *(Described as implemented in the spec body — Turn 3. Not outstanding work.)*

15. `clinical_findings.provider_id` is NOT NULL, so intents without it were
    rejected only at sync time.
    Corrected: required-field checks run offline at capture time so the clinician
    is told immediately.
    *(Described as implemented in the spec body — Turn 3. Not outstanding work.)*

16. `submitIntents` can return `pending`; `saveFinding` was reporting it as a
    failure.
    Corrected: `pending` outcomes are parked locally in the outbox and retried
    rather than surfaced as errors.

## B. NOT YET IMPLEMENTED — outstanding in every project, including this one

These eight were never implemented anywhere. They are the real outstanding work.

1. **Rejected-store ownership.** Stamp `owner_user_id` at `moveToRejected`,
   filter `listRejected` / `rejectedCount` by the current user, and refuse retry
   or discard when the recorder is not the current user. Without this, on a
   shared operatory machine clinician B sees clinician A's rejected clinical
   content.
2. **Retry mints a NEW `intent_id`** carrying `supersedes:<old_id>`. Reusing the
   rejected id means the claim row already exists, the executor is never
   reached, and retry can never succeed.
3. **An unconfirmed write returns `pending`, not `rejected`** — otherwise a
   retry mints a fresh primary key and duplicates a row that may already exist.
4. **The read-back verifies `patient_id` and `created_by`**, not merely that a
   row exists. Existence-only lets a colliding id report `accepted` while
   silently discarding the clinician's finding.
5. **Intent finalisation is a SECURITY DEFINER RPC** with `UPDATE` on `intents`
   restricted to `service_role`. Otherwise the audited party can rewrite their
   own audit history, and RLS-filtered updates return success with zero rows.
6. **`retryable` is persisted as a column**, not inferred.
7. **Payload caps:** a per-intent byte cap and a batch cap.
8. **The intent registry carries required columns as well as allowed ones.**
   `clinical_findings.provider_id` is NOT NULL — validate at enqueue, not at sync.

Plus the two items that were left unscheduled twice and are hereby scheduled:

- **Cache-age / revocation purge** — without it a removed clinician keeps
  readable offline PHI.
- **The 90-day payload redaction cron** for `intents.payload`.

And one explicit decision, recorded so it is not re-litigated:

- **An impersonated (view-as) session must NOT write to the local store.**

---

## Tier 0 — honest offline (SHIPPED)

Not local-first. No IndexedDB, no outbox, no intents, no sync. Tier 0 only
removes the white screen and replaces it with the truth.

**Service worker** — generated by `vite-plugin-pwa` (`generateSW`), emitted to
`dist/client/sw.js`, registered ONLY from `src/lib/pwa.ts`. That wrapper refuses
to register in dev, inside an iframe, on any Lovable preview host, or with
`?sw=off`, and unregisters `/sw.js` in those contexts.

**Interaction with SSR** — there is no built `index.html`. Navigations are
**NetworkFirst** (4s timeout) so a fresh deploy is served by the server on the
next navigation and a stale screen is never preferred; the cached HTML copy is
used only when the network fails. `/offline.html` is the precached last resort
for a route never opened on this device. Hashed `/assets/*` are CacheFirst;
other same-origin static is stale-while-revalidate.

**Never cached (NetworkOnly)** — `/api/*`, server functions, `/mcp`, `/lovable/*`,
`/auth`, `/kiosk`, and every share-link route: `/p/*`, `/b/*`, `/book/*`,
`/estimate/*`, `/report/*`, `/journey/*`, `/phase/*`, `/snap/*`, `/v/*`. A revoked
share link can never replay from cache. Probe requests (`?_p=`) are NetworkOnly too.

**Updates** — `registerType: 'prompt'`, `skipWaiting: false`. A new deploy raises
the "Update available" card (`UpdateAvailablePrompt`); the user chooses when to
reload. No silent mid-session swap.

**Honesty surface** — `OfflineBanner` is persistent (never collapses) while the
probe-verified connection is down; `SubmitButton` routes every mutating action
into its `notPermitted` state with "You're offline. This will be available when
you reconnect." `/install` states plainly what does and does not work offline.

**Remaining before Tier 1** — nothing typed offline survives: Tier 1 is the local
read store plus the intents outbox (Waves A–E), starting with the eight corrected
defects listed above.

---

## Stale-intent policy (DECIDED before Wave A — binding on the outbox design)

iOS may clear a site's storage without warning (eviction under pressure, and the
~7-day unused-site clearance). The app cannot prevent that; it can only make
certain the clinician was told loudly, well before the deadline. Therefore the
outbox is designed around **queue age**, not queue count, from the first line of
Wave A:

1. **Always show the oldest item's age**, never a bare count. "3 pending" is not
   information; "3 pending, oldest 6 hours" is. `useOutboxStatus` exposes
   `oldestQueuedAt`; `SyncBadge` renders the age alongside the count.
2. **48 hours → persistent visible warning.** Any intent unsynced for more than
   48h raises a warning that names the count and the oldest item and does not
   collapse or auto-dismiss (the same honesty rule as `OfflineBanner`).
3. **5 days → blocking.** New offline capture is refused until the device
   reconnects and the queue drains, with a plain explanation: work recorded but
   not sent for this long can be erased by the phone itself, so the app will not
   take more of it until what is already queued is safe.

Age is measured from `client_timestamp` (device time) because that is the only
clock available while offline; it is used **only** for this warning ladder, never
for clinical ordering (see §2, "Time").

Blocking is deliberately harsher than a warning: refusing capture is visible and
recoverable, whereas silent loss of a week of charting is neither.
