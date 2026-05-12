## Problem (verified)

The companion link (`/portal/:token`, `PatientPortalPublic.tsx`) silently drops every action a patient takes:

- `submit_patient_portal_action` only inserts a row into `patient_portal_actions`.
- Nothing in the app reads that table (verified — only ref is in generated `types.ts`). No notification, no inbox item, no appointment, no asset, no message, no journey step.
- The companion aligner card is read-only — no "I switched", "I went back", or "still wearing #X" controls. So aligner numbers never advance from the patient view, no notifications fire, no journey/lot updates happen.
- The staff-facing aligner flow (`confirmChangeDoctor`, `aligner-confirm-token`, email templates `aligner-change-confirmed/backtracked/fasttracked`) already exists but is unreachable from the public companion link.

## Goal

Every companion-link action must land in the same primary table the rest of the app already reads, so existing UIs (Notifications, Inbox, Appointments, Patient workbench Photos, Communications, Aligner timeline) pick it up automatically with no new screens, and the patient's care team gets a notification.

## Plan

### 1. Database — single migration

Rewrite `submit_patient_portal_action` to accept and route these `_action_type` values:

| action_type | What it does |
|---|---|
| `appointment_request` | Insert into `appointments` (`status='pending_confirmation'`, `source='patient_portal'`, `requested_at`, optional preferred date/time/note). Notify primary doctor + receptionist/coordinator. |
| `message` | Insert into `communications` (`case_id=patient_id`, `type='external'`, `sender_name=patient.name`, recipients = primary_doctor + secondary users). |
| `progress_photo` | Insert into `patient_assets`/`assets` (`source='patient_portal'`) so the Photos tab in the workbench shows it. Notify primary doctor + designer. |
| `aligner_change_confirmed` | Mirror `confirm_change_doctor`: insert into `aligner_changes` (kind='confirm'), advance `aligner_treatments.current_aligner_number`, recompute next due. Notify care team. Emit `aligner-change-confirmed` email to the doctor. |
| `aligner_backtrack` | Mirror back-track: insert `aligner_changes` (kind='backtrack', step into payload), update `current_aligner_number` downward, mark schedule re-baseline. Email `aligner-change-backtracked`. |
| `aligner_concern` | Patient flags pain/fit issue without changing — write a `quick_captures` entry + agent_alert with severity `warning` so the doctor sees it in the Inbox. |

For every routed action:
- Still insert the canonical row into `patient_portal_actions` (audit trail).
- Insert one row per care-team user_id into `notifications` (`title`, `body`, `link='/patient/<id>?tab=<tab>'`, severity by action).
- Insert one `agent_alerts` row scoped to the patient so it appears in `get_my_inbox`.
- All inside the SECURITY DEFINER function so the anonymous public-token caller can write.
- Validate token (existing checks for revoked/expired/PIN) before any side effect.

Realtime publication already covers `appointments`, `notifications`, `communications`, `aligner_treatments`, `aligner_changes`, `assets` — no schema changes needed there.

### 2. RPC `get_patient_portal`

Extend the `aligner` payload to include:
- `next_pending_aligner_number` (current + 1, capped at total)
- `previous_aligner_number` (current − 1, floored at 1)
- `last_change_at`
so the client can label the buttons correctly ("I switched to #X", "I went back to #X-1").

### 3. `PatientPortalPublic.tsx`

Add three actions to the Aligner card (only when an active treatment exists):

- **Primary**: `I switched to #N` (calls `aligner_change_confirmed`).
- **Secondary**: `I went back to #N-1` (opens small confirm with optional note → `aligner_backtrack`). Hidden if current is 1.
- **Tertiary link**: `Report a problem` (opens textarea → `aligner_concern`).

Improve the "Request an appointment" card: add optional preferred-date input + note before submit; show a success state ("Sent — your clinic will confirm shortly").

After each successful submit, call `reloadPortal()` so the card updates immediately.

### 4. Staff verification (no new UI)

Because everything routes through existing tables, these surfaces light up automatically:
- `Notifications` page (already subscribes to `notifications`).
- `Inbox` (already calls `get_my_inbox` over `agent_alerts` + `tasks`).
- Patient workbench: appointment shows in Schedule tab, photo in Photos tab, message in Communications tab, aligner change in Aligner timeline.
- Email: existing transactional templates fire via the existing dispatcher path used by `confirm_change_doctor`.

### 5. Out of scope

No design refactor of the companion page beyond the new buttons. No changes to staff screens. No changes to authenticated `/portal/:patientId` (that already has `AlignerProgressWidget` and `NextStepsCard`).

## Technical notes

- All new branches in `submit_patient_portal_action` must be idempotency-aware where it matters: aligner advancement uses a unique `(treatment_id, aligner_number, kind)` upsert on `aligner_changes` to prevent double-tap from advancing twice.
- Care-team resolution reuses `aligner_treatments.{primary_doctor_id, assigned_designer_id, secondary_user_ids}` for aligner actions; falls back to `patients.assigned_doctor_id` + role=`receptionist` users in the patient's company for appointment requests.
- All notification rows include `link` so click-through opens the right tab.
- Function stays `SECURITY DEFINER` with `SET search_path = public` and explicit grants to `anon`.
