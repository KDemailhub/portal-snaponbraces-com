
## Goal
Make the platform truly patient-aware: a real `patient` role linked by demographic email, RBAC-correct portal that mirrors all relevant clinical/billing/aligner data, complete email/notification routing to the patient inbox, and a system-wide speed/security pass.

## What's broken / missing today

1. **Patient role linkage is manual** — `patients.contact_email` is captured but no auto-link to a `patient`-role auth user; `user_assignments(type='patient', value=patient.id)` only created by hand. Patient sign-up never matches their case automatically.
2. **Portal is incomplete** — `PatientPortal` shows appointments/plans/consents/invoices but **no aligner tab, no clinical notes summary, no receipts, no progress photo upload, no RBAC-aware confirm/backtrack from the portal itself**.
3. **Notifications** — `sendNotification` already deduplicates and includes patient-role users, but **no email template exists for `aligner_change_due` / `aligner_overdue` / `appointment_confirmed`** (they fall back to `notification-test`). Patient demographic email is never directly emailed if no patient-role auth user exists.
4. **AlignerManageWidget** RBAC is mostly correct, but patient backtrack lacks attachment+note flow parity with doctor; no "this is YOUR aligner" header guard against cross-patient access.
5. **Edge case**: shared/journey 404 already returns 200 (fixed prior loop).
6. **Speed**: 35 realtime channel subscriptions across the app, several pages re-subscribe on every render; PatientPortal does 6 sequential look-ups before paint; widget bundle is large.
7. **Security**: `aligner_changes` UPDATE policy currently allows "self-patient" — needs verification it can't escalate to other patients; `assets` insert from patient role needs RLS check.

## Plan (single pass, ordered)

### 1. Auto-link patient demographic to patient-role auth user
- DB migration: trigger on `patients` insert/update of `contact_email` → if a `user_roles` row with `role='patient'` exists for a profile with that email, upsert `user_assignments(user_id, 'patient', patient.id, is_primary=true)`.
- Reverse trigger: on new `profiles` row whose user has `patient` role, scan `patients.contact_email` for matches and link.
- Backfill: one-shot UPDATE to link existing demo patient + any other matching pairs.

### 2. Seed proper patient demo data
- Extend `seed-demo-users` to also: create 3 demo patient cases owned by the doctor demo, with `contact_email = patient.demo@kdx.test`, one with active aligner treatment (upper+lower), one with pending invoice, one with unsigned consent. Trigger from step 1 then auto-links them so logging in as Patient Demo immediately shows real data.

### 3. Patient Portal — complete RBAC view
Refactor `PatientPortal.tsx`:
- Add **Aligners tab** that re-uses `AlignerManageWidget` per linked patient, scoped to patient RBAC (confirm current / backtrack -1 only, with attachment+note — already supported).
- Add **Clinical notes (read-only summary)** tab — patient-friendly text only (no internal codes).
- Add **Receipts** tab alongside Invoices.
- Add **Progress uploads** tab — patient can upload photos that land in `assets` tagged `patient-upload` and notify the assigned doctor team.
- Replace 6 sequential queries with a single `Promise.all` already in place but add per-tab lazy loading so first paint is just the action banner + tabs.

### 4. AlignerManageWidget hardening
- Header explicitly shows "Patient: {name} · Arch: Upper/Lower" with arch color band so patients/doctors never act on the wrong arch.
- Guard in load: if `isPatient` and `treatment.patient_id` is not in their assignments → block + redirect.
- Patient backtrack already opens action panel with attachment+note (parity ✓ — verify and keep).

### 5. Notification & email completeness
- Add three notification templates: `aligner_change_confirmed`, `aligner_change_backtracked`, `aligner_change_fasttracked`, `appointment_confirmed`, `appointment_rejected`, `progress_photo_uploaded`, all with `is_email_enabled=true`.
- Add corresponding React-Email templates in `_shared/transactional-email-templates/` (re-use existing brand styles), register, and deploy `send-transactional-email`.
- Update `sendNotification`: when `patientId` provided AND no patient-role user is linked yet, ALSO send a one-off transactional email to `patients.contact_email` directly (so the patient is notified even before they sign up).
- Update `EMAIL_TEMPLATE_MAP` with the new template names.

### 6. Security pass
- Re-audit `aligner_changes` UPDATE policy → ensure patient can only update rows where `treatment.patient_id` is assigned to them via `user_assignments`. Tighten with helper `can_access_patient`.
- Add RLS on `assets` insert: patient role can insert only when `case_id` is their assigned patient AND tags include `patient-upload`.
- Fix the runtime: `aligner_changes` `UPDATE` is currently "self-patient" via existence check — verify with a dummy query and tighten.
- Run linter + security scan after migration.

### 7. Speed & responsiveness
- Lazy-load `AlignerManageWidget`, `BulkImportDialog`, heavy widgets via `React.lazy` (already partial — extend).
- Consolidate the 4 PatientPortal data loads into a single SQL view `patient_portal_summary` returning JSON in one round-trip (RLS-safe via security definer using `can_access_patient`).
- Convert per-component realtime subscriptions on `notifications` into one shared `NotificationsContext` (avoid 12+ duplicate channels seen in audit).
- Wrap `WidgetProjection` children in `Suspense` (already done) + memoize INTENT_WIDGETS map.
- Add `<link rel="preconnect">` for Supabase URL in `index.html`.

## Files touched
- New: `supabase/migrations/<ts>_patient_link_and_security.sql`, `supabase/functions/_shared/transactional-email-templates/aligner-change-confirmed.tsx` (+ 5 siblings), updates to `registry.ts`.
- Edited: `src/pages/PatientPortal.tsx`, `src/components/hub/AlignerManageWidget.tsx`, `src/lib/notifications.ts`, `supabase/functions/seed-demo-users/index.ts`, `supabase/functions/send-transactional-email/index.ts` (registry import), `index.html`.

## Acceptance test
- Click "Seed demo users" → log in as `patient.demo@kdx.test / Demo@2024!` → portal shows real patient demographics, aligner tab with upper+lower arch, ability to confirm current stage with photo+note, pending invoice, unsigned consent, clinical summary.
- Doctor receives in-app + email notification when patient confirms aligner.
- Patient receives email at `contact_email` for plan published / invoice / aligner due, even if not yet signed up.
- Security scan returns 0 new criticals; RLS prevents patient from reading other patients' data via DevTools.
- First paint of `/` for Patient Demo < 800 ms on cold cache.

Approve and I ship in one pass.
