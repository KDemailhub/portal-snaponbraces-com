## Goal

1. Companion link shows the patient's real upcoming/next appointment and any pending change request the patient submitted.
2. Appointment module behaves like a real calendar (hour-rows, scroll, click-to-open details, confirmed drag-reschedule), with `[Day | Week | Month]` segmented toggle, fully mobile-friendly.
3. Pending booking/change requests get badges on the navigation pane (Sidebar + BottomNav).
4. All wiring across patient detail, change-request flow, booking-link flow, and notifications stays consistent.

---

## Findings (root causes)

- **Companion "Next appointment" is always empty** — `get_patient_portal()` calls `patient_portal_summary(p_id)` passing the *patient_id* as the `_user_id` argument. The summary RPC then looks for `user_assignments WHERE user_id = <patient_uuid>` and returns empty arrays. It also never emits `next_appointment` / `upcoming_appointments`, which the React portal expects.
- **Pending companion change-requests** from `/p/:token` insert into `appointment_change_requests` with `requester_kind='patient_companion'`. Staff see them on `/appointments` via `AppointmentChangeRequestsPanel`, but:
  - PatientDetail → Appointments tab does not surface them.
  - The companion portal never reads them back, so the patient sees no "Request pending" state.
- **Calendar week view** is a 7-column stack of cards with no hour rail or scroll, no detail modal — clicking a card jumps to patient page. Drag-reschedule fires with no confirmation. View switcher is a `<Select>` dropdown. Cramped at 390px.
- **Sidebar `/appointments` entry has no badge**, even though staff need to see pending booking requests + pending change requests at a glance.

---

## Changes

### A. Companion portal data (fixes the screenshot)

1. Replace `get_patient_portal` so it builds its own payload from `patient_id` (no reuse of `patient_portal_summary`). Include:
   - `next_appointment` — single soonest non-cancelled/rejected appt with `appointment_date >= today`.
   - `upcoming_appointments` — next ~5 future appointments.
   - `past_appointments` — last ~5.
   - `pending_change_requests` — open `appointment_change_requests` for this patient (so the portal can show "Reschedule requested — awaiting clinic").
   - Keep existing keys (records, branding, sections, patient, allow_self_booking, plus aligner/photos that the portal already reads via its other RPC).
2. `PatientPortalPublic.tsx`: render a "Your request is pending review" banner inside the Next-appointment card when `pending_change_requests` is non-empty, with the proposed time + status.
3. Add realtime subscription in the portal on `appointment_change_requests` filtered by `patient_id` so the banner updates without refresh (the existing `appointments` subscription stays).

### B. Patient Detail integration

4. In PatientDetail → Appointments tab, render `<AppointmentChangeRequestsPanel patientId={…}>` at the top so coordinators see companion requests in the patient context, not just the global page.
5. Extend `AppointmentChangeRequestsPanel` to accept an optional `patientId` prop and filter by it.

### C. Appointment calendar rebuild (`src/pages/AppointmentCalendar.tsx`)

6. Replace the view-mode `Select` with a segmented toggle: `[Day][Week][Month]` (shadcn `ToggleGroup`). Mobile shows the same toggle full-width.
7. **Week view** becomes a time-grid:
   - Left hour rail (08:00–20:00, 30-min rows), scrollable `max-h-[70vh] overflow-y-auto`.
   - 7 day columns on desktop; on `< sm` collapse to a swipeable single-day pager with day chips above (Mon Tue Wed…) — uses the same data, just changes which column is visible.
   - Appointments render as positioned blocks (top = start_time offset, height = duration).
8. **Day view**: full-width single column with the same hour rail.
9. **Month view**: keep grid, enlarge cells on mobile, tap-to-drill into Day.
10. Click on any appointment block → opens new `AppointmentDetailDialog` with: patient (link), provider, date/time, duration, type, room, status, notes, change-request history, and action buttons (Edit, Reschedule, Cancel with reason, Check-in, Confirm/Reject, Start/Complete — gated by `canEditAppt` + status).
11. **Drag-to-reschedule**:
    - Works on week-view day columns and (new) time rows (snap to 30 min).
    - On drop, show a confirmation `AlertDialog`: "Move {patient} from {old date+time} to {new date+time}?" with Cancel / Confirm. Only on Confirm do we PATCH + notify. Keep optimistic UI with rollback on cancel/error. Undo toast stays.
12. Touch support: enable `pointer` events for the drag handle so it works on mobile (long-press to start drag, otherwise tap = open details).
13. Keep realtime + filters + waiting-room + pending-requests cards; just relocate above/below the grid as needed.

### D. Navigation badges

14. Extend `useNavCounts` with:
    - `apptPendingConfirmation` — `appointments` rows with `status='pending_confirmation'` not deleted.
    - `apptChangeRequestsPending` — `appointment_change_requests` rows with `status='pending'`.
    - `bookingRequestsPending` — `booking_requests` rows with `status='pending'`.
    Sum these as `apptInboxCount`.
15. Sidebar: add `badge: apptInboxCount`, tone `warning` to the Appointments link. Same on BottomNav if it shows Appointments.
16. Realtime: extend the existing `nav-counts` channel to invalidate these queries on writes to `appointments`, `appointment_change_requests`, `booking_requests`.

### E. Cross-module consistency

17. When a companion change-request is approved/rejected (`appointment-change-decide`), the existing event already updates the appointment + emits notifications — verify it triggers the new portal pending banner to clear (it will, via the new realtime subscription).
18. Confirm booking-request approval (`booking-request-decide`) inserts `pending_confirmation` appointment — already true; nav badge will now reflect it.
19. Re-run security linter; new RPC keeps `SECURITY DEFINER` + `SET search_path` and only `EXECUTE` to `anon, authenticated`.

---

## Technical details

- New migration: `CREATE OR REPLACE FUNCTION public.get_patient_portal(_token uuid, _pin text)` returning self-contained JSON; drops dependency on `patient_portal_summary` for this code path. Keeps `patient_portal_summary` untouched for authenticated patient app.
- New component: `src/components/appointments/AppointmentDetailDialog.tsx`.
- New component: `src/components/appointments/ConfirmRescheduleDialog.tsx` (alert dialog).
- New component: `src/components/appointments/WeekTimeGrid.tsx` (renders hour rail + day columns + positioned blocks; handles drop targets per row).
- Modify: `src/pages/AppointmentCalendar.tsx`, `src/pages/PatientPortalPublic.tsx`, `src/pages/PatientDetail.tsx`, `src/components/appointments/AppointmentChangeRequestsPanel.tsx`, `src/hooks/useNavCounts.tsx`, `src/components/Sidebar.tsx`, `src/components/BottomNav.tsx`.
- Mobile: use `useIsMobile()` hook to switch week view between 7-col grid and single-day swipeable pager; `ToggleGroup` is touch-friendly by default.
- RLS: `appointment_change_requests` already readable to staff with `can_access_patient`; companion read of own pending requests uses the same `SECURITY DEFINER` RPC, no policy changes needed.

## Out of scope

- Email config (deferred per earlier instruction).
- Rewriting `patient_portal_summary` (separate concern — used by authenticated patient app).
- Recurring appointments / multi-resource view.
