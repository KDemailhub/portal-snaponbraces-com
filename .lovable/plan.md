## Goal

Resolve the live errors in the appointment + booking flow, clarify "Booking link" vs "Share calendar", and let the patient companion link offer the right action (Request, Reschedule, or Self-book) based on what staff enabled — while keeping every existing surface working.

---

## 1. Fix the visible bugs first

**a) `function digest(bytea, unknown) does not exist`** (legacy "Booking link" button on /appointments)
- Root cause: legacy migration `20260504223125_*` and `20260512170108_*` call unqualified `digest(...)` inside `provider_booking_tokens` RPCs. `pgcrypto` isn't on the function's `search_path`, so creating/validating a legacy token throws.
- Fix in one tiny migration: recreate the three RPCs (`create_provider_booking_token`, `validate_booking_token`, `consume_booking_token`) with `extensions.digest(...)` (consistent with the newer companion-PIN function) and `SET search_path = public, extensions`.
- No data loss; existing tokens keep working because the hash algorithm is unchanged.

**b) Two buttons doing similar things** ("Booking link" vs "Share calendar")
- They are two generations of the same feature. Decision: keep the new system (`booking_links` + `/b/:token` + Inbox approval) and retire the legacy one cleanly.
  - Rename the new one's button to **"Share booking link"** (single source of truth) on `AppointmentCalendar`.
  - Remove the old "Booking link" button from the calendar header. The legacy `BookingLinkDialog` and `/book/:token` page stay deployed for a release so already-printed QR codes keep resolving, but no new entry points create them.
  - Add a one-line tooltip on the new button: "Generate a public link patients/leads use to request a slot. Requests land in your Inbox as pending."

**c) PatientDetail dynamic-import failure** (runtime error in current snapshot)
- Verify the recently added `ShareBookingLinkDialog` import path / lazy chunk and fix any stray import so the page loads. Quiet fix.

---

## 2. Clarify booking-link scopes (in UI copy + docs)

The three scopes already exist in DB; we surface what each means inside `ShareBookingLinkDialog`:

| Scope | When to use | Behaviour |
|---|---|---|
| **Clinic share (general)** | Public link for new or existing patients to self-request a slot | No patient pre-bound. Requester fills name/phone/email. Lands in Inbox. |
| **Patient companion** | One specific patient (e.g. emailed to them) | Patient is pre-bound; their name auto-fills. Used by the companion-link "Book a slot" action below. |
| **Lead capture** | Marketing / referral | Same as clinic share, but tagged as `lead_capture` so CRM Hub can route the resulting request into a lead pipeline instead of an existing patient. |

Add a small helper line under the Scope dropdown explaining the selected option. No DB change.

---

## 3. Slot picker: only show truly available slots

Today `booking-link-resolve` already returns slots derived from `appointments` + `availability_blocks` + `booking_link_settings`. Improvements:

- Also subtract `personal_blocks` for that provider so soft self-blocks hide too.
- Group slots by day and render past/booked times as **disabled chips** (greyed out with tooltip "Unavailable") in `PublicBookV2`, so patients see a real calendar grid, not a flat list. Today/tomorrow appear first; weekday filter from settings is respected.
- Add a 5-minute server-side cache key on `(link_id, day)` to keep responses fast.

No new tables; just edge-function logic and a React grid component.

---

## 4. Companion link gets three context-aware actions

Inside `PatientPortalPublic.tsx` the **Appointments** card chooses what to show, in this order:

1. **Reschedule / Cancel** — shown per upcoming appointment (already wired to `RequestAppointmentChangeDialog`). Keep as-is.
2. **Book a slot** — shown only when the staff-side companion-link settings have `allow_self_booking = true` *and* a usable provider exists. Click → calls `appointment-companion-mint-booking-link` → redirects to `/b/:token` (already wired). If the call fails or the toggle is off, this button is hidden.
3. **Request appointment** — fallback when self-booking is disabled or no provider mapping exists. Opens the existing change-request dialog in "new request" mode, no PIN re-entry.

The toggle is added in the patient's existing **Share settings** dialog as one new checkbox: **"Allow patient to self-book from companion link"** (default off). Stored on `patients.share_token_allow_self_booking boolean default false`. RLS unchanged.

---

## 5. Calendar: simpler, richer

Small, additive polish on `AppointmentCalendar`:

- Header buttons reduced to: **Today · ‹ › · View (Day/Week/Month) · Search · Export · Share booking link · + New**.
- Each appointment chip shows: time · patient · status dot · provider initials. Hover = quick peek (uses the existing `AppointmentPeek`).
- Drag-to-reschedule already opens reason capture; add a confirm toast with Undo (5 s).
- Empty-day cells show a faint "+ slot" affordance that opens the New dialog with that day prefilled.
- Lane-by-provider stays available via the provider picker; default view is "all my circle".

No new pages, no new libs.

---

## 6. Pending items from the previous plan (closed in this pass)

- ✅ Companion link "Book a slot" (built in last pass; we just gate it on the new toggle).
- ✅ `ShareBookingLinkDialog` on calendar header (already mounted; we rename + clarify).
- 🔧 Inbox surfacing of `appointment_change_request` and `booking_request` (verify the RPC migration applied; spot-fix if not).
- 🔧 Realtime: ensure `booking_requests` and `appointment_change_requests` are in `supabase_realtime` publication so Inbox badges update live.
- ⏭ FullCalendar multi-provider lane upgrade and `GlobalAppointmentDialog` Zustand store remain on the roadmap but are out of scope for this fix-and-clarify pass — they're additive and don't block the user-visible issues above.

---

## Database changes (one small migration)

1. Recreate the 3 legacy `provider_booking_tokens` RPCs with `extensions.digest(...)` + safe `search_path` (fixes the toast error).
2. `ALTER TABLE patients ADD COLUMN IF NOT EXISTS share_token_allow_self_booking boolean NOT NULL DEFAULT false;` (no RLS change needed).
3. Ensure `booking_requests` and `appointment_change_requests` are in `supabase_realtime` (idempotent `ALTER PUBLICATION ... ADD TABLE` guarded by `IF NOT EXISTS`-style DO block).

No destructive changes. No breaking RLS edits.

---

## Files touched (summary)

- **Migration** (new): legacy-RPC fix + `share_token_allow_self_booking` column + realtime publication.
- `supabase/functions/booking-link-resolve/index.ts` — subtract `personal_blocks`, group by day.
- `src/pages/PublicBookV2.tsx` — day-grid slot picker with disabled chips.
- `src/components/booking/ShareBookingLinkDialog.tsx` — scope helper text.
- `src/pages/AppointmentCalendar.tsx` — remove legacy "Booking link" button; rename + tooltip on new one; minor header polish.
- `src/components/ShareSettingsDialog.tsx` — new "Allow self-booking" checkbox.
- `src/pages/PatientPortalPublic.tsx` — show "Book a slot" only when toggle is on; otherwise show "Request appointment".
- `src/pages/PatientDetail.tsx` — fix the dynamic-import error (quiet).

---

## Open question before I start

Should the legacy `/book/:token` page and `BookingLinkDialog` be **removed entirely now** (cleaner, but any printed QR codes break), or **kept resolving for one release** with the staff entry point removed (recommended)?