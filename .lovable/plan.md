

# E2E simulation harness + audit round 3 + patient portal expansion

Three coordinated workstreams. Each is small, additive, reversible.

---

## Workstream A — End-to-end simulation harness

A **scripted Deno test** (`supabase/functions/_shared/e2e-simulation.test.ts`) that walks every realistic permutation and asserts each step lands the right `domain_events`, `event_reaction_runs`, and `notifications` rows. Output is a markdown report at `/mnt/documents/e2e-report.md` with PASS/FAIL per scenario.

### Scenarios covered (12 flows, each with assertions)

1. **Appointment lifecycle** — request → confirm → check-in → in-progress → completed → bill → follow-up scheduled.
2. **Appointment edit/cancel/rebook** — request → confirm → reschedule → cancel → re-request → confirm.
3. **No-show flow** — request → confirm → no-show → reminder fires → rebook.
4. **Direct clinical flow (walk-in)** — no appointment → log finding → SOAP note → bill procedure → no follow-up.
5. **Clinical → plan → production → delivery** — finding → plan → approve → job auto-created → 6-stage Kanban transitions → delivered → plan completed.
6. **Design workbench direct** — case request submitted → converted → plan + production job spawned → Kanban transitions.
7. **Standalone production** — manual production job (no plan/case) → Kanban → dispatch → delivered.
8. **Aligner lifecycle** — aligner treatment created → change due → confirmed → next due → overdue alert (pulse) → patient confirms via token.
9. **Inventory low-stock** — transaction lowers stock → trigger fires → notify_inventory reaction → acknowledge.
10. **Invoice paid** — draft → sent → paid → notify_accounts → patient timeline entry.
11. **Consent signed** — template assigned → patient signs → consent.signed event → clinical workflow gate clears.
12. **Case request entry** — case_request submitted → notify coordinators/sales → converted → patient created → invoice + job auto-created.

For each step the harness checks:
- Row exists in `domain_events` with expected `event_type`, `aggregate_id`, `patient_id`.
- For each matching `event_reactions` row, a `event_reaction_runs` row with `status='success'` exists (or expected `skip` reason).
- Recipients got `notifications` rows (count + role check).
- No duplicate notifications (regression guard for the previous double-fire bug).

Failures append to the report with the exact missing row + the sql to inspect. The harness is idempotent (uses a dedicated test patient prefix `E2E_*` and cleans up at the end).

---

## Workstream B — Audit round 3 (findings + fixes)

From this exploration, six concrete gaps surfaced beyond what audits 1 and 2 closed.

### B1. Three appointment events still missing
Triggers cover `confirmed`, `cancelled`, `no_show`. Missing:
- `appointment.checked_in` (kiosk + manual check-in)
- `appointment.completed` (when status flips to `completed`)
- `appointment.rescheduled` (when `appointment_date` or `start_time` changes on a confirmed/scheduled row)

**Fix**: extend the existing `emit_appointment_status_change` function and add a new `emit_appointment_rescheduled` AFTER UPDATE OF date/time. Seed three reactions:
- `notify_provider_checked_in` → notify_role(coordinator, doctor of provider_id)
- `notify_followup_after_completed` → no-op handler that just leaves a timeline trail (UI surfaces it)
- `notify_patient_rescheduled` → notify_patient_doctor

### B2. Double-notify on appointment confirm/cancel/reject
`AppointmentCalendar.updateStatus()` calls `sendNotification()` directly AND triggers fire reactions. Result: provider gets two in-app notifications per cancel. Same in `KioskCheckIn.tsx`.

**Fix**: remove the manual `sendNotification` calls in `AppointmentCalendar.tsx` (cancel/confirm/reject branches) and `KioskCheckIn.tsx`. Let the bus handle fan-out. Keep `logStateChange` (it writes the audit + timeline entry, which the bus does not).

### B3. `aligner.change_overdue` reaction targets nobody usable
Pulse emitter sends `primary_doctor_id` in payload. The seeded reaction uses `notify_role` which reads `config.roles`, ignoring payload. Doctors never get the alert.

**Fix**: add a new dispatcher handler `notify_user_from_payload` that reads a configurable `payload_key` (e.g. `primary_doctor_id`) and inserts a notification for that user. Update the aligner reaction to use it. Reusable for any future "notify the user named in the payload" pattern.

### B4. `humanise()` covers 5 of 14 event types
`LifecycleTimeline` shows generic text for: `case_request.*`, `consent.signed`, `clinical_finding.created`, `appointment.cancelled/no_show/checked_in/completed/rescheduled`, `shipment.created/delivered`, `aligner.change_overdue`, `invoice.overdue`, `production.capacity_overload`, `treatment_plan.completed`.

**Fix**: expand the `humanise()` map with friendly copy + per-aggregate icons (ClipboardCheck for consent, Truck for shipment, AlertTriangle for overdue, etc.).

### B5. Patient timeline currently shows internal events
Today the lifecycle tab in `PatientDetail` is staff-only by virtue of the page being staff-only. But Workstream C will surface a similar timeline in `PatientPortal` — patients must NOT see internal events like `production.capacity_overload`, `inventory.low_stock`, `case_request.submitted` rationale, raw stage names like `qc`/`ready_dispatch`.

**Fix**: introduce a small `lib/patient-event-allowlist.ts` listing patient-safe event types + per-event humanizer. The new `PatientJourneyTimeline` component renders only allowlisted events with patient-friendly copy ("Your aligners are being polished" instead of "stage qc").

### B6. Receptionist cannot read appointment-related audit_logs
Audit_logs staff-read policy lists production/coordinator/dispatch/designer/accounts/customer_agent — not `receptionist`. They run check-in but cannot see the audit trail of their own actions.

**Fix**: extend the policy to include `receptionist` for `target_type IN ('appointment','patient')`.

---

## Workstream C — Patient portal expansion

Five additions on top of the now-clean event stream.

### C1. New "Journey" tab in `PatientPortal`
`PatientJourneyTimeline` component reading from `domain_events` filtered by allowlist (B5). Grouped by "Today / This week / Earlier". Each entry has friendly copy + an icon + an optional deep-link CTA into another portal tab (consent → consents, invoice → invoices, aligner → aligners).

### C2. "Next steps" prompt card at top of portal
Computes from current state and renders up to 3 actionable cards:
- Nearest unconfirmed appointment → "Confirm" / "Reschedule" buttons
- Unsigned consent → "Sign now" CTA
- Unpaid invoice → "View invoice" CTA
- Overdue aligner change → "I switched" confirm CTA

### C3. Patient-side appointment self-management
- **Reschedule own pending/confirmed**: open dialog → propose new date/time → original goes to `cancelled` (reason: "rescheduled by patient") + new pending request created. RLS already permits insert+cancel for patients on their own.
- **Confirm/decline staff-proposed reschedule**: when staff modifies a confirmed appointment, status flips to `pending_confirmation` and the patient sees an action card.

### C4. Aligner self-confirmation surfaced
Move the already-RLS-allowed "I switched to aligner N" action out of the aligners detail view and into the Next-Steps card when an aligner is due. Patient can confirm in one tap; writes `aligner_changes.confirmed_at` + `confirmed_via='patient_portal'`.

### C5. Recent updates flyout in portal header
A small bell icon in the portal header showing the last 5 unread `notifications` for the patient. Clicking jumps to the relevant tab. Reuses the existing `useNotifications` context.

No schema changes for C1–C5.

---

## Files to change

**Workstream A**:
- `supabase/functions/_shared/e2e-simulation.test.ts` (new — Deno script with assertions)
- `/mnt/documents/e2e-report.md` (output artifact, regenerated each run)

**Workstream B**:
- New migration `audit_v3_appointment_events` — extend appointment triggers, seed 3 reactions, extend audit_logs receptionist policy.
- `supabase/functions/event-dispatcher/index.ts` — add `notify_user_from_payload` handler; update aligner reaction config.
- `src/pages/AppointmentCalendar.tsx` — drop redundant `sendNotification` calls.
- `src/pages/KioskCheckIn.tsx` — drop redundant `sendNotification` call.
- `src/components/LifecycleTimeline.tsx` — expand `humanise()` + per-aggregate icons.
- `src/lib/patient-event-allowlist.ts` (new).

**Workstream C**:
- `src/components/portal/PatientJourneyTimeline.tsx` (new)
- `src/components/portal/NextStepsCard.tsx` (new)
- `src/components/portal/PortalNotificationsFlyout.tsx` (new)
- `src/components/portal/AppointmentRescheduleDialog.tsx` (new)
- `src/pages/PatientPortal.tsx` — wire Journey tab, mount NextStepsCard, mount flyout, add reschedule action.

---

## Order of execution

1. Apply audit fixes (B1–B6) so the bus is clean.
2. Run E2E harness (A) → produce baseline + delta report.
3. Build patient portal expansion (C) on the clean event stream.
4. Re-run E2E to confirm no portal-side regressions.

After this pass: every transition the user listed produces exactly one event and exactly one notification per intended recipient; the lifecycle timeline reads naturally for both staff and patients; patients can self-serve appointment rescheduling, consent signing, and aligner confirmations from a single Next-Steps card; the harness becomes the regression guard for future changes.

Reply **continue** to execute all three workstreams in order, or pick one (**A / B / C**).

