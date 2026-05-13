## Goal

Close the loop on the patient companion booking flow: provider sees pending requests + notification → confirms → patient companion view updates instantly. Add provider-facing controls for working hours, slot defaults, and blackouts. Wire RBAC end-to-end.

## What's already in place (keep)

- `booking_requests`, `booking_links`, `availability_blocks`, `booking_link_settings` tables with RLS.
- `emit_booking_request_event` trigger fires `booking_request.received` / `.approved` / `.rejected`.
- `get_my_inbox` already returns `booking_request` rows for admin/coordinator/customer_agent and the link's provider.
- `BookingCalendarPanel` slot picker + recently added realtime `appointments` subscription on the patient companion view.
- Permission seeds: `booking_link.create/view/revoke/decide/administer`, `appointments.block_hard`, `appointments.note_self`.

## Gaps to fix

### 1. Notification when a patient books from companion link
Today `booking_request.received` is emitted to `events`, but no notification row is created for the provider/coordinator queue. The bell stays empty.

**Fix:** add a small notifier (DB trigger calling `notify_users(...)` or a row in `notifications`) that, on `booking_requests` INSERT:
- Notifies `link.provider_user_id` + everyone with role `coordinator` / `customer_agent` of the company.
- Title: "New booking request · {requester_name}", deep link `/appointments?tab=requests&request_id=...`.
- Severity `info`, channel `in_app`.

### 2. Provider/coordinator UI to confirm or reject
Add a **"Booking Requests" tab + side panel** on `AppointmentCalendar` (and a small KPI tile already wired in `RoleDashboardOverview`).

- Table of pending `booking_requests` for: links the user provides for, links they created, or any if admin/coordinator/customer_agent (matches existing RLS).
- Each row: requester, requested slot, notes, link patient (if patient_companion), conflict warning if slot collides with existing appointment / blackout.
- Actions: **Approve** → calls existing `booking-request-decide` edge function (already inserts the appointment with `status='pending_confirmation'`). **Reject** with reason. **Reschedule**: opens the existing appointment editor pre-filled.
- Realtime subscription on `booking_requests` so the tab badge and list refresh live.
- Patient-link rows that have no `patient_id` open an inline "Pick / create patient" picker before approve (the edge function already requires `patient_id`).

### 3. Companion view updates after staff confirm
Already wired (realtime on `appointments` filtered by `patient_id`). We will additionally:
- Show the **status pill** (Pending / Confirmed / Checked-in / Completed) on the next-appointment card.
- Show a small toast "Your appointment was confirmed" when realtime delivers a status change to `confirmed`.
- Add a "Reschedule / Cancel" link that opens `RequestAppointmentChangeDialog` (already exists) so the patient can act after confirmation.

### 4. Companion calendar — let patient pick any month / any day
`BookingCalendarPanel` currently shows a fixed 14-day strip.

- Replace the strip with a **month grid** using `Calendar` (`react-day-picker`) at the top, plus a slot list for the selected day.
- "← / →" arrows to walk months up to `horizon_days` (from `booking_link_settings`).
- Days outside provider weekdays / fully booked / blocked are disabled.
- Mobile: bottom-sheet layout already in place; calendar collapses into a date pill + horizontal time-slot scroller.
- Resolver edge function (`booking-link-resolve`) already returns `slots[]` for the provider; extend it to accept a `from`/`to` window so we can fetch one month at a time on demand instead of the default 21 days.

### 5. Working hours + defaults — provider-level overrides
Today `booking_link_settings` is one global row. Make it per-provider:

- New table `provider_booking_settings(user_id pk, slot_minutes, day_start_minute, day_end_minute, lead_time_minutes, horizon_days, weekdays int[], default_appt_type, updated_at, updated_by)`.
- `booking-link-resolve` reads provider override, falling back to the global singleton.
- New page section under **Settings → My booking preferences** (any user with `appointments.note_self`).
- Admin-only **Settings → Booking defaults** edits the global `booking_link_settings` (`booking_link.administer`).
- Fields: weekdays (multi-toggle Mon–Sun), day start / end (time pickers), slot duration (15/20/30/45/60), lead time, booking horizon, default appointment type + duration when creating from a request.

### 6. Block non-available slots (one-off and recurring)
Use existing `availability_blocks` (provider-scoped, RLS already self-write).

- New "Blackouts" panel inside **My booking preferences** and on `AppointmentCalendar` ("Block time" button visible only with `appointments.block_hard` — admin/doctor seeded).
- Form: start / end datetime, optional reason ("Lunch", "Surgery", "Leave"), optional weekly recurrence (`rrule` text field, parser later — store first occurrence + a `recurrence` json now).
- Calendar grid renders blocks as striped overlays; resolver already excludes them.
- Bulk delete + edit; audit via existing `logAction`.

### 7. RBAC wiring summary

| Capability | Role(s) | Source |
|---|---|---|
| Create booking link | admin, coordinator, customer_agent, doctor | `booking_link.create` (seeded) |
| Decide request (approve/reject) | admin, coordinator, customer_agent, provider self | `booking_link.decide` + edge fn check |
| Edit own working hours / blackouts | doctor, admin, any user with `appointments.block_hard` | `provider_booking_settings.user_id = auth.uid()` |
| Edit global booking defaults | admin only | `booking_link.administer` |
| See pending requests in inbox | admin, coordinator, customer_agent, link provider/creator | already in `get_my_inbox` |
| Patient companion view | token-gated, no auth | unchanged |

### 8. Wiring + safety pass

- Add `booking_request` notifications to `useNotifications` so the bell renders them.
- Confirm `Messages` page still excludes booking events (it uses event-type filter — verify after notifier change).
- Add a tab badge on `AppointmentCalendar` showing pending request count (subscribed realtime).
- Add a `RoleDashboardOverview` quick-action "Review booking requests" gated on `booking_link.decide`.
- Performance: paginate request list (50/page); index already covers `(status, created_at desc)`.
- Ensure `appointment-companion-mint-booking-link` continues to set `scope='patient_companion'` and `patient_id` so the companion realtime + auto-link works.

## Technical changes

### Migrations
1. `provider_booking_settings` table + RLS (self read/write, admin all).
2. Trigger `notify_booking_request_received` → inserts notification rows for provider + coordinators + customer agents.
3. Optional: add `recurrence jsonb` to `availability_blocks`.

### Edge functions
- Update `booking-link-resolve`: accept `from`/`to`; merge `provider_booking_settings` over global.
- Update `booking-request-decide`: emit notification to requester email/SMS hook (reuse existing transactional email path) on approve.

### Frontend
- `src/pages/AppointmentCalendar.tsx`: add "Requests" tab + "Block time" button + blackout overlay.
- `src/components/booking/BookingRequestsPanel.tsx` (new): list, approve/reject/reschedule with patient picker.
- `src/components/booking/BookingCalendarPanel.tsx`: month-grid picker, mobile time-slot scroller, status toast.
- `src/pages/Settings.tsx`: new "Booking" section with `MyBookingPreferences` (provider) and `GlobalBookingDefaults` (admin).
- `src/components/booking/BlackoutsManager.tsx` (new): list/create/delete `availability_blocks`.
- `src/hooks/useNotifications.tsx`: render `booking_request` notifications with `/appointments?tab=requests` deep link.
- `src/pages/PatientPortalPublic.tsx`: status pill + confirm toast + reschedule entrypoint.

## Out of scope (call out, do later)
- SMS confirmations to patients (needs Twilio/SES wiring).
- Full RRULE parser for recurring blackouts (we store JSON now, parse in a follow-up).
- Per-room / per-chair booking (only per-provider for now).