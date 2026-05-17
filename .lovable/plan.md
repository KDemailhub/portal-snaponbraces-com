## 1. Fix Aligner module crash (root cause of the screenshot error)

**Symptom**: `cannot add postgres_changes callbacks for realtime:aligner-overdue-<patientId> after subscribe()`.

**Cause**: `AlignerOverdueBadge` uses a channel name keyed only by `patientId`. The same patient renders the badge in two places (`PatientAlignersTab` and `AlignerManageWidget`). Supabase returns the already-subscribed channel for the second mount; calling `.on()` on it throws and crashes the whole tab.

**Fix** (surgical, single file):
- `src/components/aligner/AlignerOverdueBadge.tsx`: give each hook instance a unique channel suffix using `useId()` (or a `useRef(crypto.randomUUID())`) so duplicate mounts don't collide.

Audit the same anti-pattern in:
- `useAppointmentChangeRequests` (`acr-badge-${appointmentId}`) — same risk if a row appears twice; apply the same unique-suffix fix.

## 2. Drag-and-drop reschedule on `/appointments`

Currently the calendar has zero drag wiring. Add lightweight HTML5 drag-and-drop (no new deps) to the **week** and **day** views (skip month — too cramped):

- Make each appointment card `draggable`, carry `appointmentId` in `dataTransfer`.
- Each hour cell per day column becomes a drop target (`onDragOver` preventDefault, `onDrop` reads id).
- On drop: compute new `appointment_date` + `start_time` (snap to the dropped hour, optional 15-min sub-snap from drop Y-offset), preserve duration, update DB, optimistic UI update, toast with **Undo** (revert to original slot).
- Permissions: only fire when `canEditAppt` is true; otherwise card is not draggable.
- Side-effects already in place: realtime subscription will refresh other clients; appointment notification + state-change log fires via the same path used by status changes (reuse existing `logStateChange` + `sendNotification` with reason "Rescheduled via drag").
- Mobile: HTML5 DnD doesn't work on touch — keep existing tap-to-edit dialog as fallback; no behavior change on mobile.

**Files**:
- `src/pages/AppointmentCalendar.tsx` — add `handleDragStart`, `handleDrop`, `rescheduleAppointment(id, date, time)` helper, wire onto week/day cells and cards.

## 3. Verify

- `tsc --noEmit` + `vitest run`.
- Reload `/patient/<id>` → confirm AlignerOverdueBadge no longer crashes when both widgets mount.
- On `/appointments` week view → drag a card to another hour/day → row updates, toast with Undo appears, realtime reflects change.

## Out of scope

- Month-view drag, touch DnD, resize-to-change-duration, cross-provider drag rules. Flag for a follow-up if you want them.
