# Final Closure Pass — Archives, Links, Confirmation

## What I found during audit

### 🔴 Gap 1 — Archive restore/delete is silently broken for 4 entity types

`src/pages/AdminArchives.tsx` was extended last pass to **fetch** archived `expenses`, `production_jobs`, `communications`, `journeys` (lines 178–191), and the tabs render with their counts. **But** the `tableMap` inside `restore()` (line 201–209), `permanentDelete()` (line 270–278), and `handleBulkAction()` (line 321–329) was **not** updated. Clicking Restore or Delete on any of those four tab types falls through `if (!table) return;` and does nothing — no toast, no error.

**Fix:** add the 4 missing mappings to all three `tableMap` literals (or extract to a module-level constant — preferred, eliminates the three-copy drift).

### 🟢 Verified working

- **Share links — plan / phase / journey:** `get-shared-report` edge function reads `share_token` regardless of status (Phase 1 fix held). `PlanEditor` ensures token exists on every save (line 434–442). `share-tokens.ts` revoke/expiry intact. `JourneyView` and `ReportView` both call the function correctly.
- **Booking + companion links:** All 6 edge functions present and deployed: `booking-link-generate`, `booking-link-resolve`, `booking-request-submit`, `booking-request-decide`, `appointment-companion-request`, `appointment-companion-counter-respond`, `appointment-companion-mint-booking-link`. Routes `/book/:token` and `/b/:token` both wired in `App.tsx`.
- **Realtime / events / notifications:** Last pass's lint scripts green (13/13 notification coverage, 9/9 project surfaces), realtime publication covers all 17 core tables.
- **RBAC matrix:** 175 rows across 13 non-admin roles seeded.

## Plan

### Step 1 — Fix archive restore/delete for the 4 new types
- Extract the duplicated `tableMap` literal in `AdminArchives.tsx` into a single module-level constant `ARCHIVE_TABLE_MAP`.
- Add entries: `expense → expenses`, `production_job → production_jobs`, `communication → communications`, `journey → journeys`.
- Replace all three inline copies (`restore`, `permanentDelete`, `handleBulkAction`) with the constant.
- For `journey` restore: also clear `deleted_at` + `deleted_by` (already covered by the generic `else` branch on line 227).

### Step 2 — Smoke-verify end-to-end links
- Read `JourneyView`, `ReportView`, `PublicBookV2`, `PublicBooking` quickly to confirm no broken imports / dead state.
- Run `scripts/lint-project-surfaces.mjs` and `scripts/lint-notification-coverage.mjs` to confirm still green.
- Query DB to confirm `treatment_plans`, `phases`, `patients`, `journeys` all have at least one row with a live `share_token` so future links won't 404 in production.

### Step 3 — Update `docs/production-readiness-report.md`
Append a **Pass 3 closure note** listing:
- Archive restore parity (4 types fixed) ✅
- Link surface verification table (plan / phase / journey / patient / booking-v1 / booking-v2 / companion) ✅
- Lint re-run results ✅
- Outstanding: email custom-domain configuration (deferred to user per prior agreement).

### Step 4 — Deliver checklist report in chat
Compact pass/fail table with the 7 link types + 4 restored archive types + 2 lint scripts. One line per item.

## Out of scope (per user)
- Email/domain config for `info.inkd.snaponbraces.com` — user said they'll handle in separate workspace.
- New features; this pass is closure-only.

## Files touched
- `src/pages/AdminArchives.tsx` (refactor + 4 mappings)
- `docs/production-readiness-report.md` (Pass 3 appendix)

No migrations needed.
