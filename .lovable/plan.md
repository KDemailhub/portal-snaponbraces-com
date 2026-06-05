
# Production Hardening — Round 4

Four parallel workstreams from the chosen options. All additive; no breaking changes to existing flows.

## 1. Multi-Country Timezone Wiring

**Goal:** Every user has a country + IANA timezone in backend; every appointment/booking/calendar surface renders in the relevant clinic/user TZ instead of the visitor browser's TZ.

**Schema (migration):**
- Add `country` (text, ISO-2) and ensure `timezone` (text, IANA) on `profiles`. `timezone` already exists at signup via prior work; add `country` and backfill where possible.
- Add `timezone` to `settings_entities` (clinic-level override) — fallback chain: appointment.tz → clinic.tz → owner.profile.tz → 'Asia/Kolkata'.
- Add `get_effective_tz(patient_id uuid)` SECURITY DEFINER helper for server-side resolution.

**Frontend:**
- New `src/lib/countries.ts` — ISO-2 → default IANA TZ map (~250 entries, curated).
- `src/pages/Auth.tsx` signup form: replace raw TZ dropdown with **Country** dropdown (searchable); auto-fills TZ; advanced disclosure lets user override TZ.
- `src/pages/TeamManagement.tsx`: admin can edit any user's country + TZ.
- `src/pages/Profile.tsx`: user can edit their own country + TZ.
- New `src/lib/tz.ts` with `formatInTz(date, fmt, tz)`, `nowInTz(tz)`, `toUtc(local, tz)` wrapping `date-fns-tz`.
- Refactor TZ-sensitive surfaces to use clinic/owner TZ:
  - `AppointmentCalendar`, `AppointmentList`, `KioskCheckIn`
  - `PublicBooking`, `PublicBookV2`, booking link emails
  - Appointment change request UI + decide edge function
  - Notification emails — already server-side, pass `recipient_tz` to template renderer.

**Bundle impact:** +~15 KB (`date-fns-tz` + country list).

## 2. Legacy Dummy User Cleanup

**Goal:** Bulk-archive invoices owned by `@dummy.local` users, then delete the user accounts.

**Edge function:** new `cleanup-legacy-dummy-users` (admin-only, JWT-verified):
1. Lists all profiles with `email like '%@dummy.local'`.
2. For each: copies their invoices/receipts/expenses into `user_archives` (existing table) with `reason='legacy_dummy_cleanup'`.
3. Soft-deletes invoices/receipts (set `deleted_at`, keep for audit).
4. Calls `auth.admin.deleteUser` for each.
5. Returns a summary report.

**UI:** add a button in `/admin/data-quality` → "Cleanup Legacy Dummy Accounts" that calls the function and shows the report (dry-run toggle first).

## 3. Asset Dedup Backfill

**Goal:** One-shot server job to rehash all pre-existing `assets`, repoint `asset_links` to the canonical row, and soft-delete extras.

**Edge function:** new `asset-dedup-backfill` (admin-only):
1. Pages through `assets` (chunked 500/run) where `sha256` is NULL or duplicate.
2. Downloads bytes from storage, computes SHA-256.
3. If a canonical row (earliest created_at with same hash + bucket) already exists, repoint all `asset_links.asset_id` to canonical and soft-delete the dupe.
4. Idempotent; safe to re-run.

**UI:** button in `/admin/data-quality` with progress count + dry-run toggle.

## 4. FAB Registry Coverage

Add `useRegisterFab` + contextual FAB to:
- `src/pages/ProductionDashboard.tsx` → "New Production Job"
- `src/pages/Inventory.tsx` → "Add Inventory Item"
- `src/pages/CRMHub.tsx` → "New Contact"
- `src/pages/BillingList.tsx` → "New Invoice"

Pure additive — uses existing pattern from clinical/case modules.

## 5. Admin MFA Enforcement

**Migration:** add `mfa_required` boolean to `app_feature_flags` (default false for now; user can flip per role).

**Auth flow:** in `src/hooks/useAuth.tsx` post sign-in:
- If user is admin AND no verified TOTP factor exists, redirect to `/profile?enroll_mfa=1` with a banner that blocks navigation until enrollment completes.

**Profile page:** new MFA section using `supabase.auth.mfa.enroll` (TOTP) + QR code (use `qrcode` lib already in dep tree if present; otherwise inline SVG).

## Execution Order

1. Migration (TZ columns + helper, feature flag).
2. Backend services + edge functions (cleanup, dedup, MFA enrollment helpers).
3. Frontend wiring (Auth signup, Profile, TeamManagement, calendar/booking surfaces).
4. FAB registry additions.
5. Admin Data Quality UI buttons.
6. QA: lint scripts (`lint-notification-coverage`, `lint-project-surfaces`), manual smoke per role.

## Out of Scope (deferred per user choice)

- `.limit()` rollout on 190 uncapped queries.
- Orphan page file deletion (verified still routed).
- Knowledge service M1 stub upgrade.

## Risks & Mitigations

- **TZ migration of stored timestamps:** all DB timestamps stay UTC (`timestamptz`); only display layer changes. Zero data migration needed.
- **Country dropdown UX:** use Combobox with search to avoid long scroll.
- **MFA lockout:** provide recovery codes during enrollment; admin can reset via service-role function.
- **Dummy user cleanup:** dry-run mandatory before destructive run; archives are restorable.
