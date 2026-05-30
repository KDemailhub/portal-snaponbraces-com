## Goal

Three targeted improvements + a verification pass — all wired into the existing appointment / companion-link / booking-link system without breaking current data or share links.

---

## 1. Timezone captured at registration & used everywhere bookings are computed

**Why:** Today the clinic timezone defaults silently to `Asia/Kolkata`. Users in other regions get morning slots cut off. The companion link must always render in the clinic's timezone (not the visitor's browser TZ) so a patient in another city cannot accidentally book a slot that is "evening" for the clinic but shows as "morning" to them.

**DB migration**
- `profiles.timezone TEXT` (nullable, default `Asia/Kolkata`).
- Backfill existing rows with `Asia/Kolkata`.
- On first sign-in via `ensure-root-admin` / signup handler, if `profiles.timezone` is null, set from request body.

**Auth/Registration UI (`src/pages/Auth.tsx`)**
- Add a "Timezone" `<Select>` on the Sign-Up tab (searchable, seeded from `Intl.supportedValuesOf('timeZone')`, default = `Intl.DateTimeFormat().resolvedOptions().timeZone`).
- Pass selected TZ into the signup flow and persist to `profiles.timezone` immediately after `signUp`.

**Profile page (`src/pages/Profile.tsx`)**
- Add same timezone selector so existing users can update it. Saves to `profiles.timezone`.

**Booking settings propagation**
- When a provider has no row in `provider_booking_settings`, `booking-link-resolve` falls back to `profiles.timezone` (provider) before falling back to global `booking_link_settings.timezone`. Order: `provider_booking_settings.timezone` → `profiles.timezone` of `provider_user_id` → `booking_link_settings.timezone` → `Asia/Kolkata`.
- The chosen TZ is returned in the response (already done) so the public booking page renders slot labels in clinic TZ.

**Public booking pages (`PublicBookV2.tsx`, `PublicBooking.tsx`)**
- Render slot times using `Intl.DateTimeFormat(undefined, { timeZone: settings.timezone, hour:'2-digit', minute:'2-digit' })` instead of the browser default. Show a small "Times shown in {clinic TZ}" caption so the patient understands.
- Submit payload continues to send UTC ISO timestamps so server-side conversion is unchanged.

---

## 2. Existing appointments must always appear as busy in companion / public booking links

**Status:** `booking-link-resolve` already queries `appointments` + `availability_blocks` + `personal_blocks` and excludes overlapping slots via `localApptToUtc`. The recent timezone fix made overlap detection correct. The reported "Liam had an appointment but link still showed it" came from two gaps:

a. The query filters `status IN ('pending','pending_confirmation','confirmed','in_progress')` — but staff-created appointments default to `scheduled`. **Fix:** include `'scheduled'` (and `'checked_in'`) in the busy-status list.

b. `appointment_date` filter uses `startTs.toISOString().slice(0,10)` which is a UTC date — for IST clinics this can drop the first day. **Fix:** compute the date string in the clinic TZ (using `Intl.DateTimeFormat` with `timeZone`) for both `gte`/`lte` bounds.

Also extend the `appointments` select to include `provider_id` and double-check the existing `.eq('provider_id', link.provider_user_id)` clause is correct — confirmed.

No schema change needed.

---

## 3. Double-click an empty time cell in Day/Week view → opens "New Appointment" prefilled

**Files**
- `src/components/appointments/WeekTimeGrid.tsx`: add `onCellDoubleClick(dateIso, hhmm)` prop and wire `onDoubleClick` on each background cell (already keyed `${iso}-${time}`).
- `src/pages/AppointmentCalendar.tsx`:
  - Pass handler that calls `setFormDate(iso); setFormStartTime(hhmm); setFormPatientId(''); setDialogOpen(true);`.
  - The existing "New Appointment" `<Dialog>` (line 729) is reused — no new component.
- Month view: clicking a day cell already drills into day; add the same double-click prefill on month cells (defaults time to `09:00`).
- Mobile: double-tap fires the same handler (HTML `dblclick` works on touch when zoom is disabled — already the case for the grid).

Patient selector inside the dialog stays editable so the slot is a default, not a lock.

---

## 4. Cross-module verification & tests

**Automated**
- Run `bunx vitest run` — existing suite includes `appointment-change-decide.test.ts`. Confirm green.
- `bun run lint` via the existing lint scripts (`lint-notification-coverage`, `lint-project-surfaces`).
- Smoke-test `booking-link-resolve` via `supabase--curl_edge_functions` with a known token to confirm:
  - Response includes `timezone` field
  - A morning slot (09:00 clinic TZ) is present
  - An existing scheduled appointment is excluded from `slots[]`

**Manual wiring confirmation (no code change, just verify)**
- Companion link `pending_change_requests` still populated by `get_patient_portal` (untouched).
- Patient detail Appointments tab still shows `AppointmentChangeRequestsPanel` (untouched).
- Nav badges `apptInboxCount` still subscribe to realtime (untouched).
- Plan/phase/journey public share tokens (`get-shared-report`, etc.) untouched — no link format changes.

---

## Out of scope (will not touch)
- Recurring appointments, multi-resource calendar.
- Auto-detect/auto-switch user TZ on every login (we capture once, editable in Profile).
- Email template TZ rendering — already uses stored local times.

---

## Files changed

**New migration**
- `profiles.timezone` column + backfill.

**Edge function**
- `supabase/functions/booking-link-resolve/index.ts` — add `scheduled`/`checked_in` to busy statuses; TZ-aware date bounds; profile-TZ fallback.

**Frontend**
- `src/pages/Auth.tsx` — timezone select on sign-up.
- `src/pages/Profile.tsx` — timezone select for existing users.
- `src/pages/PublicBookV2.tsx`, `src/pages/PublicBooking.tsx` — render slot labels in clinic TZ + caption.
- `src/components/appointments/WeekTimeGrid.tsx` — `onCellDoubleClick` prop.
- `src/pages/AppointmentCalendar.tsx` — wire double-click → prefilled new-appointment dialog; same for month cells.

**Tests**
- Run existing vitest suite + edge-function curl smoke checks; no new test files unless a regression is uncovered.
