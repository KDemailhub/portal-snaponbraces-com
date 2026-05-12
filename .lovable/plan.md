## Goal

Adopt INEO Connect's appointment + booking-link system into the dental platform without disturbing what already works (Project = patient identity, circle-based RBAC, billing engine, production module, companion link, inbox, notifications). Every patient-touching surface — coordinator calendar, kanban, patient detail, companion link, inbox, lifecycle timeline, emails, PWA — speaks one shared appointment vocabulary.

---

## What we adopt

1. **Shareable booking links** — token + QR + TTL + max-uses + revoke + audit, optionally PIN-gated (matches the existing companion-link PIN pattern).
2. **Public booking page** at `/book/:token` — patients/leads pick a slot, get a `pending_confirmation` appointment.
3. **Hard availability blocks** (`availability_blocks`) — provider marks themselves unavailable; coordinators cannot book over.
4. **Soft personal notes** (`personal_blocks`) — *every authenticated role* can mark "busy" on their own calendar (warning, not block).
5. **Formal change-request workflow** (`appointment_change_requests`) — patient or staff proposes reschedule/cancel → coordinator (or owning doctor) approves. Replaces the ad-hoc `AppointmentRescheduleDialog`.
6. **Multi-provider FullCalendar lanes** — day/week/list, color-by-status / color-by-provider, drag-to-reschedule with reason capture, conflict + block aware.
7. **Global Appointment Dialog** mounted once, triggered by a zustand store from anywhere (kanban card, patient detail, command palette, journey timeline, inbox).
8. **Reschedule history** strip on every appointment.
9. **Conflict + block-aware booking guards** on every insert/update path (one helper, called server-side and client-side).

Skip (already covered by this app):
- INEO's specialist/clinic/dentist directory tables — we use `patients` + `doctors` + circle-based scoping.
- INEO's `inquiries` — we have CRM Hub + case submission.
- INEO's finance/credit subledger — billing engine already shipped.

---

## Companion-link "Request an appointment" (per your ask)

The patient companion link (`/p/:token`) gets a new **Appointments** card:

- Lists upcoming + past appointments for this patient.
- Each upcoming row has **Reschedule** and **Cancel** buttons → opens `RequestAppointmentChangeDialog` inline (no PIN re-entry, since the token already gates the page). Submits `appointment_change_requests` (status `pending`); coordinator/doctor sees it in their inbox and approves.
- Below that, a **"Request a new appointment"** button.
   - If the patient is already linked to a doctor (their case's primary doctor), this button **navigates to the shared booking link** for that doctor (the same `/book/:token` URL the clinic shared with them — we look up the latest active link for `provider_id = doctor.user_id`, scope = "patient_companion"). One click → they land on the calendar with available slots.
   - If no active shared booking link exists, the dialog falls back to the change-request flow ("Ask the team for a new appointment", with reason + preferred window) so the patient is never dead-ended.
- All submissions emit `appointment.requested.via_companion` and fan out to the patient's care circle (doctor, coordinator, customer_agent) via in-app + email.

Result: the patient companion link, the booking link, and the staff calendar are three views of the same workflow.

---

## Roles, circles, and permission wiring

The dental platform's RBAC is *circle-based* (lab/clinic/doctor/company), so every new permission is mapped onto existing roles — no new roles introduced.

| Capability | Roles allowed | Notes |
|---|---|---|
| `appointments.view` | admin, doctor, coordinator, customer_agent, accounts, sales, dispatch, designer, production, receptionist, lab, clinic | scoped by `can_access_patient` |
| `appointments.create` | admin, doctor, coordinator, customer_agent, receptionist | only these can mint a real `pending`/`confirmed` row |
| `appointments.edit` | admin, doctor (own), coordinator, customer_agent, receptionist | doctors restricted to appointments where they're `provider_id` |
| `appointments.cancel` | admin, coordinator, customer_agent, doctor (own) | patients keep their existing self-cancel of `pending_confirmation` |
| `appointments.block_hard` | admin, doctor (own) | writes `availability_blocks` |
| `appointments.note_self` | **every authenticated role** (admin, user, doctor, coordinator, customer_agent, accounts, sales, production, dispatch, designer, receptionist, lab, clinic) | writes `personal_blocks` for `owner_user_id = auth.uid()` only — RLS enforces self-only |
| `booking_link.create` | admin, coordinator, customer_agent, doctor (own calendar) | clinic users can mint links for *their circle's* doctors |
| `booking_link.view` | admin, coordinator, customer_agent, doctor, clinic, lab (read-only audit) | |
| `booking_link.revoke` | admin, coordinator, customer_agent, link creator, owning doctor | |
| `booking_link.decide` (request approval) | admin, coordinator, customer_agent, owning doctor | |
| `appointments.companion_request` | implicit — gated by companion-link PIN/token, not by user role | |

Circle scoping rules (re-uses existing helpers):
- A clinic user can only mint a booking link for a doctor in **their clinic's circle**.
- A lab user can only view appointments for patients/projects in **their lab's circle** (read-only).
- A doctor only ever sees their own calendar lane unless they also hold coordinator/admin.
- `availability_blocks` and booking-link inserts are guarded by `can_access_patient` / `is_in_circle_of` (existing helper) on the provider.

All these keys go into `permissions` + `role_permissions` via one migration so the existing **AdminPermissionsMatrix** picks them up automatically — admins can fine-tune per role without code changes.

---

## Database changes (one migration)

New tables (all with RLS, audit triggers, and realtime publication):

- `availability_blocks` (provider_user_id, starts_at, ends_at, reason, created_by)
- `personal_blocks` (owner_user_id, starts_at, ends_at, reason) — owner-only RLS
- `appointment_change_requests` (appointment_id, request_type, proposed_start, proposed_end, reason, status, requested_by, decided_by, decision_note, decided_at)
- `booking_links` (provider_user_id, scope: `clinic_share`/`patient_companion`/`lead_capture`, token_hash, token_prefix, pin_hash NULL, expires_at, max_uses, used_count, revoked_at, revoked_by, created_by, purpose)
- `booking_requests` (link_id, requester_name/phone/email, requested_start, requested_end, notes, status, decision_*, appointment_id NULL)
- `booking_link_settings` (singleton: default_ttl_minutes, slot_minutes, day_start/end, lead_time, horizon_days, weekdays)

**Schema bridge (non-destructive):** keep `appointments.appointment_date + start_time + duration_minutes` exactly as-is. Add **generated stored columns** `scheduled_start timestamptz` and `scheduled_end timestamptz` so all new conflict/block logic (and FullCalendar) reasons in timestamptz. Existing pages, kanban, kiosk, and analytics keep reading the old columns. Indexes on `(provider_id, scheduled_start)`.

New seed: permission rows + role_permission rows for every key above + companion notification templates.

Realtime publication: add `appointments`, `appointment_change_requests`, `availability_blocks`, `personal_blocks`, `booking_requests` to `supabase_realtime`.

Audit + lifecycle: triggers on the four new tables write into `audit_logs` and emit patient `events` (`appointment.created`, `.rescheduled`, `.cancelled`, `.change_requested`, `.confirmed`, `booking_link.minted`, `booking_link.revoked`, `booking_request.received`, `booking_request.decided`) so the **Lifecycle Timeline** and **Inbox** pick them up with zero extra wiring.

---

## Edge functions (4 new + reuse existing email)

- `booking-link-generate` (auth, JWT verified) — checks `booking_link.create` perm + circle, mints raw token, stores hash, returns raw token *exactly once*.
- `booking-link-resolve` (public, no JWT) — token-gated; returns provider name + open slots derived from `availability_blocks` + existing `appointments` + `booking_link_settings`. Per-IP rate-limited.
- `booking-request-submit` (public, no JWT) — token-gated insert into `booking_requests`; idempotent on `(link_id, requester_phone, requested_start)`.
- `booking-request-decide` (auth) — `booking_link.decide` perm; on approve/reschedule, inserts the real `appointments` row (status `pending`) so all downstream wiring (kanban, journeys, billing prompts) fires naturally.
- `send-transactional-email` — reuse; add 7 templates (`appointment-requested`, `-confirmed`, `-rejected`, `-rescheduled`, `-cancelled`, `booking-request-received`, `booking-request-decided`).

All four new functions live in `supabase/functions/<name>/index.ts`, return CORS, validate input with Zod, and write `audit_logs`.

---

## UI surfaces

New under `src/components/appointments/`:
- `useAppointmentDialog.ts` — zustand store.
- `GlobalAppointmentDialog.tsx` — single mount in `App.tsx`.
- `QuickAppointmentDialog.tsx` — replaces ad-hoc forms; calls the shared conflict+block guard.
- `RequestAppointmentChangeDialog.tsx` — used by patients (companion), doctors, coordinators, sales.
- `BlockTimeDialog.tsx` (hard) + `PersonalBlockDialog.tsx` (soft, all roles).
- `RescheduleHistory.tsx` — shown in patient detail, peek panel, companion link.
- `AppointmentPeek.tsx` — the right-rail card used by calendar + kanban + inbox so the same UX appears everywhere.

New under `src/components/booking/`:
- `ShareBookingLinkDialog.tsx` — QR + copy + TTL + max-uses + optional PIN + revoke list.
- `BookingLinkAuditTab.tsx` — admin/coordinator view of historic links.

Pages:
- `src/pages/AppointmentCalendar.tsx` — upgraded to FullCalendar lanes (lazy-loaded). Provider picker reuses existing `EntityCombobox` for doctors. Doctors only see their own lane unless staff.
- `src/pages/PublicBooking.tsx` — refactor to call `booking-link-resolve` + `booking-request-submit` (replacing the current RPC pair). Adds an `InstallPWAButton` chip on success.
- `src/pages/PatientPortalPublic.tsx` (companion link) — new **Appointments** card with reschedule/cancel/request-new (per the section above).
- `src/pages/DoctorDashboard.tsx` — new "My availability" tab using `BlockTimeDialog`.
- `src/pages/Inbox.tsx` + `InboxNext.tsx` — render the two new request types.
- `src/pages/AdminPermissionsMatrix.tsx` — no code change; new keys appear automatically.

Wiring touchpoints (so nothing dangles — every place the old appointment dialog or reschedule path was used):
- `Sidebar`, `BottomNav`, `MoreDrawer`, `CommandPalette` — single "New appointment" trigger calling `openAppointmentDialog()`.
- `WorkflowKanban` card menu → `Schedule appointment` action.
- `PatientDetail` header → `Book follow-up` + `Share booking link` buttons.
- `LifecycleTimeline` → render new event types.
- `KioskCheckIn` → unchanged (still reads same `appointments` row).
- `useRelationalNav` → cross-link appointment ↔ patient ↔ plan ↔ phase tabs.
- `useNavCounts` → add pending change-requests + booking-requests count chips.
- `NotificationSettings` → expose toggles for the 7 new templates per role default.
- `AdminShareAudit` → list booking links alongside existing share tokens (one shared audit surface).

---

## Risks & mitigations

- **Schema drift** between `appointment_date+start_time` and INEO's timestamptz pattern — solved by **generated columns** (read-only, no migration to existing rows). Old code untouched.
- **Patient companion abuse** — change-request submissions from the public companion page are still PIN/token-gated; rate-limited; cannot directly mutate `appointments` (only `appointment_change_requests`).
- **Booking-link token leakage** — hashed at rest, prefix-only preview, TTL + max-uses + revoke + audit + per-IP rate limit + optional PIN.
- **Circle-scoping mistakes** — every insert path uses the existing `is_in_circle_of` / `can_access_patient` helpers; one shared `assert_can_book(provider_user_id, patient_id)` guard called from both UI and edge function.
- **RBAC explosion** — only 8 new permission keys; admin matrix UI handles tuning; no new roles.
- **Calendar perf** — FullCalendar lazy-loaded; queries scoped to `range.start/end`; realtime patches cache instead of refetch.
- **Notification noise** — defaults: in-app ON for everyone, email ON only for the recipient persona that owns the action (e.g., patient gets `appointment-confirmed`; coordinator gets `booking-request-received`). All toggleable.
- **Existing `AppointmentRescheduleDialog` removal** — replaced in-place; deletion only after every call site is migrated (compile-time enforced).
- **Existing `get_public_booking_slots` / `create_public_booking` RPCs** — keep them for one release; rewrite `PublicBooking` to call the new edge functions; mark old RPCs deprecated, drop in a follow-up.

---

## Benefits

- One unified appointment workflow across kanban, patient detail, calendar, companion link, inbox, and emails.
- Patients can self-reschedule and self-request new visits via the companion link with no phone calls.
- Doctors finally have a self-serve way to block their own time.
- Every role gets a "personal note" calendar overlay — useful for lab/clinic/sales/dispatch too.
- Every change is auditable and surfaces on the Lifecycle Timeline.
- Coordinators get a true multi-doctor day view with drag-to-reschedule.
- Booking links share one audit surface with existing share tokens.

---

## What I will NOT do in this plan (called out for your decision)

If you want any of these folded into the same implementation pass, say so before I start; otherwise they go to a follow-up plan:

- **Coachmark tours** for the new flows.
- **MFA step-up** before high-impact actions (delete appointment, revoke active link, mass-cancel).
- **WhatsApp deep-link CTA** baked into booking-link share + companion appointment cards (we already have the WhatsApp helper, just not wired here).
- **Recurring appointments** (INEO doesn't have them either; needs its own design).
- **Calendar ICS export / .ics email attach** — note: email infra has no attachments; would be a "download .ics" link in the email instead.
- **Two-way Google Calendar sync** — large scope; would need per-user OAuth.

If this plan looks right, approve and I'll execute it as one cohesive change set: migration → edge functions → shared components → page wiring → companion-link integration → notification templates → realtime + audit triggers → cleanup of the deprecated dialog/RPCs.
