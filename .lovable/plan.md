# Offline warm-up + sensor close-out + honest scope statement

## What this turn does

1. **Cache warm-up on sign-in** — the offline cache currently fills only by visiting screens, so a clinician who installs the app and goes offline sees nothing. Add a sign-in warm-up that proactively fetches and caches the four allow-listed surfaces while online, without any pre-browsing.
2. **Connection sensor (step 3)** — verified already built in this workspace: `vite.config.ts` emits `CONNECTION_SIGNAL` from the service worker, `/api/public/ping` is NetworkOnly, `useConnectionStatus` is tri-state, `SubmitButton` refuses offline saves and warns on degraded, `useSubmitGuard` has the 8s/25s timeouts, Guard #6 exists. This turn **re-verifies it end-to-end** rather than rebuilding; fixes only if verification finds a gap.
3. **Plain scope statement in `docs/local-first.md`** — what offline means after steps 1–3, stated as scope, not a defect.

## 1. Warm-up design

**Answer to feasibility: yes, and it fits in one turn.** All four surfaces already have payload-building code on their screens; the warm-up reuses exactly that code so the shapes can never diverge.

- **Extract shared fetchers** (new `src/lib/offline-warmup-fetchers.ts`):
  - `fetchInboxPayload()` — the `get_my_inbox` RPC + row mapping, extracted from `useInbox`.
  - `fetchProjectsListPayload()` — patients + phases + plans including the `canAccessPatient` client-side scope filter, extracted from `Dashboard.fetchData`.
  - `fetchAppointmentsWeekPayload(weekStart)` — appointments + patients + profiles + doctors, extracted from `AppointmentCalendar`.
  - `fetchProjectDetailPayload(patientId)` — the clinical-shape payload builder from `PatientDetail` (line ~606).
  - Each screen is refactored to call its fetcher, so screen and warm-up share one definition of the payload.
- **New `src/lib/offline-warmup.ts` + `useOfflineWarmup()` hook**, mounted once in `src/routes/_shell.tsx`. Writes go through the existing `saveSnapshot`, so the allow-list kinds, per-user keying, entry caps, and byte caps are enforced by the layer that already exists.
- **What gets warmed, per sign-in:**
  - `inbox` (1 entry) and `projects-list` (1 entry).
  - `appointments-week` for the **current week and next week** — that covers today and tomorrow even across a week boundary (2 of the 3 retained slots).
  - `project-detail` for the patients who have appointments **today or tomorrow**, up to the existing LRU cap of 10.
- **Rules:**
  - Runs once per session per user, only when the connection sensor reports `online`.
  - Runs **after** the access fingerprint is established — `saveSnapshot` silently refuses before that, so ordering matters.
  - **Skipped entirely during impersonation** — an admin impersonating must not fill the device cache under another user's key.
  - Idle-scheduled (after first paint) and low-concurrency (2 at a time), so sign-in is not slowed by a burst of queries.
  - Best-effort: any single surface failing does not block the others or the app.

## 2. Sensor verification (not rebuild)

- Confirm Guard #6 (`lint-service-worker.mjs`) passes against the emitted `sw.js`.
- Re-run the fault-injection proxy check (hang/destroy sockets) and report the measured time from real failure to the offline banner / disabled submit buttons.
- Confirm the previously open "~40s window where submit buttons stay enabled on a cached shell" is closed by the probe + signal path.
- Fix only what the measurement proves broken.

## 3. Documentation

- `docs/local-first.md`: add a plain "What offline means today" section: **after steps 1–3, offline gives READ-ONLY access to a small, warmed-on-sign-in set (inbox, my projects, this/next week's appointments, up to 10 scheduled patients' detail). No writes are possible offline until Tier A. Anyone expecting to work offline today will be disappointed — that is scope, not a defect.** Also reconcile the stale header that says nothing in Tier C is built.
- `docs/PRODUCTION-STATUS.md`: correct the stale line claiming "no service worker, no read cache" to the honest current state.

## Verification (evidence, not assertion)

- Playwright, as a test login, online: sign in, **visit nothing**, then confirm IndexedDB holds rows for all four kinds with the user's key and current fingerprint.
- Same session, network killed: open Inbox, Projects, Appointments, and one warmed patient — each renders from cache with the "as of" stamp; a **non-warmed** patient shows the honest empty state.
- Impersonation session: confirm zero warm-up writes.
- All seven build guards pass; production build clean.

## Technical notes

- No new cache kinds, no cap changes, no schema changes, no migrations.
- Guard #7 (`lint-offline-cache.mjs`) covers the new call sites automatically because kinds stay literal.
- Risk watch: the four screen refactors are the only touch of working code; each is mechanical (move query block into a fetcher, call it from the screen).
