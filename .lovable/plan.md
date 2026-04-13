

# Check-in → Doctor Assignment, Session Control, Notifications Hardening

## What I Found

### 1. Check-in has no doctor selection
`AppointmentCalendar.tsx` line 119-127: `updateStatus` just sets `checked_in_at/by` but never lets reception pick/change the doctor (`provider_id`). The appointment already has a `provider_id` set at creation, and a `provider_name` column exists but is unused. Reception needs a dialog at check-in time to confirm or reassign the doctor.

### 2. Doctor has no real-time awareness of check-ins
No realtime subscription on `appointments` table. Doctors only see changes on manual page reload. No notification is sent on check-in.

### 3. No single-session enforcement
No mechanism prevents a user from logging in on multiple tabs/devices simultaneously, which risks data conflicts.

### 4. Notifications missing for many critical events
`sendNotification` is only called in ~6 places. Missing for:
- Appointment created/rescheduled/cancelled
- Check-in (notify assigned doctor)
- Plan finalized / un-finalized
- Clinical finding created/edited/deleted
- Procedure started/completed
- Consent signed
- Any deletion or archival event
- Appointment reminders

### 5. Realtime not on appointments
No `supabase_realtime` publication for `appointments` table — doctors and receptionists can't see live status updates.

## Plan

### 1. Check-in with Doctor Assignment Dialog
- In `AppointmentCalendar.tsx`, replace the simple "Check In" button with a dialog that:
  - Shows the current assigned doctor (from `provider_id`)
  - Allows receptionist to change the doctor via a dropdown of available providers (fetched from `profiles` + `user_roles` where role = 'doctor' or 'admin')
  - On confirm: updates `status`, `checked_in_at`, `checked_in_by`, and optionally `provider_id` + `provider_name`
  - Sends notification to the assigned doctor: "Patient [name] has checked in for their [time] appointment"

### 2. Single-Session Enforcement
- Add a `user_sessions` mechanism using a `BroadcastChannel` + Supabase presence:
  - On login, generate a unique `session_id` and store it in `sessionStorage`
  - Subscribe to a per-user Supabase Realtime presence channel
  - If another presence joins the same user channel, the older session shows a modal: "You've been signed in from another device" and signs out
  - This is lightweight, requires no new DB table, and works across tabs and devices

### 3. Realtime for Appointments
- Add `appointments` to `supabase_realtime` publication via migration
- Add realtime subscription in `AppointmentCalendar.tsx` to auto-refresh on changes
- Doctor's dashboard/calendar updates live when a patient checks in

### 4. Comprehensive Notification Triggers
Add `sendNotification` calls for all critical events across modules:

| Event | Where | Recipient |
|---|---|---|
| Appointment created | `AppointmentCalendar.tsx` createAppointment | Patient (via patientId) |
| Appointment rescheduled | (new reschedule action) | Patient + doctor |
| Appointment cancelled | updateStatus → cancelled | Patient + doctor |
| Check-in | check-in dialog | Assigned doctor |
| Finding created | `ClinicalFindingsPanel.tsx` | Patient (via patientId) |
| Plan finalized | `TreatmentPlanOptionsPanel.tsx` | Patient (via patientId) |
| Plan un-finalized | (if exists) | Patient (via patientId) |
| Procedure started/completed | `ProcedureExecutionInline.tsx` | Patient (via patientId) |
| Consent signed | `PatientPortal.tsx` / `ConsentFormEditor.tsx` | Provider |
| Entry deleted/archived | Archive actions | Admins |

### 5. Add Missing Event Types to NotificationSettings
Expand `EVENT_TYPES` in `NotificationSettings.tsx` to include:
- `appointment_created`, `appointment_rescheduled`, `appointment_cancelled`
- `patient_checked_in`
- `finding_created`, `procedure_started`, `procedure_completed`
- `consent_signed`
- `plan_finalized`, `plan_unfinalized`
- `entry_deleted`, `entry_restored`

## Files to Modify

| File | Action |
|---|---|
| `src/pages/AppointmentCalendar.tsx` | Add check-in dialog with doctor picker, realtime subscription, notification calls for create/cancel/checkin |
| `src/components/ClinicalFindingsPanel.tsx` | Add sendNotification on finding save |
| `src/components/ProcedureExecutionInline.tsx` | Add sendNotification on start/complete |
| `src/components/ConsentFormEditor.tsx` | Add sendNotification on consent generation |
| `src/pages/PatientPortal.tsx` | Add sendNotification on consent sign |
| `src/pages/NotificationSettings.tsx` | Add missing event types |
| `src/components/SessionGuard.tsx` | New: single-session enforcement component |
| `src/App.tsx` | Wrap with SessionGuard |
| SQL migration | Add `appointments` to `supabase_realtime`, install `handle_new_user` trigger if still missing |

## Implementation Order
1. SQL migration (realtime + trigger)
2. Check-in dialog with doctor assignment + notifications
3. Single-session enforcement
4. Add notification triggers across all modules
5. Expand notification event types

