## Status (May 13, 2026)

- ✅ A — Appointment change-request loop (staff decide panel, companion accept/decline, supersede triggers)
- ✅ B — Production module unification: extracted `<ShipmentsPanel/>`, mounted under `/production?tab=shipments`, `/dispatch` aliased to the same panel.
- ✅ C — Perf foundations: shared `QueryClient` with 30s staleTime + no refetch-on-focus; `useNavCounts`/`useInbox` cached; all heavy pages lazy-loaded in `App.tsx`; PipelineKanban memoized; ShipmentsPanel realtime-synced.
- ✅ `<ProductionJobCard/>` extracted — PipelineKanban now consumes the shared card; available for patient/ledger/search reuse with `density="ledger"`.
- ✅ Vitest: `appointment-change-decide.test.ts` guards the approve / propose_new / companion-respond wire contracts.
- ➖ `RealtimeProvider` dedupe — re-evaluated and dropped: no two hooks subscribe to the same table; existing channels are already filtered (`notifications` filtered by user_id, focused per-table channels in nav-counts/booking/acr panels). A single multiplexed channel would actually slow dispatch.
- ✅ Mobile audit (360px): change-request and booking panels use `flex-wrap` on action rows + truncation; `ShipmentsPanel` collapses primary CTA label under `sm`; tabs in `/production` scroll horizontally on narrow viewports.

## Goal

Close gaps surfaced from real use: the "request change" loop on a confirmed appointment, aligner tracking integration with Production, and inconsistent Production module wiring across the project surfaces. Then a production-readiness sweep (mobile, speed, reliability).

---

## 1. Close the Appointment Change-Request Loop

Today: a patient/doctor can submit a change request → a row lands in `appointment_change_requests` and shows in the inbox, but there is **no staff decision UI and no edge function** to act on it. The original confirmed appointment is left untouched and the requester gets no feedback.

Build:

- **Edge function `appointment-change-decide`** (service role, JWT-verified):
  - Inputs: `request_id`, `decision` ∈ `approved | rejected | propose_new | leave_as_is`, optional `proposed_start/end`, `decision_note`.
  - `approved` → update the source `appointments` row (date/time/end), set `status='confirmed'` (or `cancelled` for cancel-type), close the request as `approved`, mark any *other* pending requests on the same appointment as `superseded` (prevents duplication).
  - `rejected` / `leave_as_is` → close request with reason, no appointment mutation.
  - `propose_new` → keep request open but flip to `counter_proposed`, store counter time; companion view shows "Accept / Decline counter".
  - All branches: `emit_event('appointment.change_decided', …)` and trigger transactional email (reuse `appointment-rescheduled` / `appointment-rejected` templates).
- **DB migration**:
  - Add `appointment_change_requests.status` values `superseded`, `counter_proposed`, `accepted_by_requester`.
  - Trigger on INSERT `appointment_change_requests` → notify appointment.provider + coordinator/customer_agent (mirrors `notify_booking_request_received`).
  - Trigger to auto-`superseded` other pending requests when one is approved.
- **Staff UI**: new `AppointmentChangeRequestsPanel` (sibling of `BookingRequestsPanel`), mounted at top of `/appointments`. Per row: Approve, Reject (reason), Propose new (date/time picker), Leave as is. Realtime on the table. Conflict-warning when slot collides with another appointment.
- **Inbox**: `appointment_change_request` rows already render; switch their link to `/appointments?request_id=<id>` and auto-open the panel scrolled to that row.
- **Companion view (`PatientPortalPublic`)**: show pending request status badge under the appointment; if `counter_proposed`, render Accept / Decline buttons (calls token-gated edge fn `appointment-companion-counter-respond`). Realtime on `appointment_change_requests` for that appointment.
- **Click on appointment**: in `AppointmentCalendar`, opening an appointment shows a "Pending change request" pill linking to the panel; staff can also kick off "Request change" from the same dialog (uses existing `RequestAppointmentChangeDialog` with `requesterKind='staff'`).

Outcome: every confirmed appointment has exactly one canonical state; no duplicate appointments are created, the requester always gets an outcome, and the inbox/notifications reflect it.

---

## 2. Aligner Tracking ↔ Production ↔ Patient

Today: `AlignerLotsTracker`, `PatientAlignersTab`, `PlanTrackingChip` live on the patient/plan side. Production-side `production_jobs` (job_type `aligner`) and `device_lots` exist, but:
- `ProductionJobEntry` for an aligner job doesn't surface the patient's aligner stages or current wear-week.
- `PipelineKanban` doesn't show the aligner stage badge.
- The patient Aligners tab doesn't link back to the production job that produced the trays.

Make it bidirectional and explicit:

- **Patient module**: `PatientAlignersTab` already owns the clinical view (per-stage progress, change confirmations). Add a "Production" sub-section listing the `production_jobs` that fulfilled each lot (link → `/production/job/:id`).
- **Production module**: 
  - `ProductionJobEntry` for `job_type='aligner'`: embed `AlignerLotsTracker` (read-only when not assigned, editable for designer/production roles) and a "Plan stages" mini-strip showing which stages this job ships.
  - `PipelineKanban`: aligner cards show `Stage X–Y of N` chip and overdue state from `aligner_stages.expected_change_at`.
- **Inbox**: `overdue_aligner` already exists — confirm its link goes to the patient Aligners tab, not a 404.
- **Source of truth**: aligner tracking *modules* (lots, stages, change events) live under both contexts but read from the same tables (`device_lots`, `aligner_stages`, `aligner_change_events`) — no duplication.

Outcome: aligner tracking is valid in **both** modules with one data spine. Patient view = clinical timeline; Production view = manufacturing/lot lifecycle; cross-links in both directions.

---

## 3. Production Module Navigation Consistency

Symptom: clicking "Production Board" in the nav doesn't feel synced with the project (patient) view, Kanban board, or ledger.

- **Single canonical Production page** (`/production`) with tabs: Overview · List · Kanban · Shipments · Lots. Currently `ProductionDashboard` and `DispatchDashboard` overlap; collapse Dispatch into a `/production?tab=shipments` deep link (keep route alias for backwards compat).
- **Project (patient) Production tab** uses the same `JobStageStrip` and same Kanban card component as the global view — extract `<ProductionJobCard>` so styling/actions cannot drift.
- **Global Kanban** (`/kanban`): when the Production lane filter is active, clicking a card opens the same drawer used in `/production?view=kanban` (currently two different drawers).
- **Patient Ledger**: every `production_jobs` row already shows; add the same status pill + stage strip used elsewhere, and a "Open in Production" link.
- **Cross-module breadcrumbs**: when navigating from a patient → job → shipment → invoice, the back-stack uses `useRelationalNav`. Audit each entry point so the breadcrumb reads `Patient › Job › Shipment › Invoice`, not bare page titles.

---

## 4. Production-Readiness Sweep

### Wiring + correctness
- Audit every `supabase.from('production_jobs')` / `case_requests` / `shipments` mutation: must go through `src/services/production.ts` so `emit_event` fires consistently. Replace ad-hoc updates found in `WorkOrderDetail`, `ProductionJobEntry`, `DispatchDashboard`.
- Verify `can_access_patient` is invoked in every new RLS policy added in steps 1–3.
- Add a vitest covering: change-request approval supersedes siblings; aligner overdue inbox link resolves; production job emits event on stage change.

### Mobile
- `AppointmentCalendar`, `ProductionDashboard`, `Billing`, `PatientDetail` workbench tabs: verify horizontal scroll at 360px, sticky header, FAB doesn't overlap primary CTA.
- `BookingRequestsPanel` + new `AppointmentChangeRequestsPanel`: collapse action row to icon-only buttons under `sm`.
- `RequestAppointmentChangeDialog`: already responsive; double-check sticky footer.
- Audit any `min-w-[…]px` that forces horizontal overflow.

### Speed + reliability
- Add `staleTime` (60s) and `refetchOnWindowFocus: false` to high-frequency queries: `useInbox`, `useNavCounts`, production list, kanban.
- Replace per-row `supabase.from('patients').select` lookups in `BookingRequestsPanel` with a single batched `in('id', […])` (already partially done; finish for change-requests panel).
- Memoize `PipelineKanban` columns (`useMemo` keyed on jobs length + filter signature).
- Realtime channels: dedupe — currently `Messages`, `useNavCounts`, `useNotifications` each open separate channels for `events`. Centralize through a single `RealtimeProvider`.
- Bundle: verify `react-day-picker`, `framer-motion`, heavy admin pages are lazy-loaded via `React.lazy` in `App.tsx`.

### Final QA matrix
| Surface | Mobile | Realtime | Empty | Error |
|---|---|---|---|---|
| /appointments | ✓ | ✓ | ✓ | toast |
| /production (all tabs) | ✓ | ✓ | ✓ | toast |
| Patient › Production | ✓ | ✓ | ✓ | inline |
| Patient › Aligners | ✓ | ✓ | ✓ | inline |
| Companion link | ✓ | ✓ | ✓ | inline |
| /inbox/next | ✓ | ✓ | ✓ | toast |

---

## Files (high-level)

**New**
- `supabase/functions/appointment-change-decide/index.ts`
- `supabase/functions/appointment-companion-counter-respond/index.ts`
- `src/components/appointments/AppointmentChangeRequestsPanel.tsx`
- `src/components/production/ProductionJobCard.tsx` (extracted)
- `src/providers/RealtimeProvider.tsx`
- migration: change-request decision states + triggers + notify

**Modified**
- `src/pages/AppointmentCalendar.tsx`, `src/pages/PatientPortalPublic.tsx`
- `src/pages/ProductionDashboard.tsx`, `src/pages/DispatchDashboard.tsx`, `src/pages/PatientLedger.tsx`, `src/pages/PatientDetail.tsx`, `src/pages/ProductionJobEntry.tsx`, `src/pages/GlobalKanban.tsx`, `src/pages/WorkOrderDetail.tsx`
- `src/components/aligner/PatientAlignersTab.tsx`, `src/components/production/PipelineKanban.tsx`, `src/components/production/JobStageStrip.tsx`
- `src/hooks/useInbox.tsx`, `src/hooks/useNavCounts.tsx`, `src/hooks/useNotifications.tsx`
- `src/services/production.ts`, `src/components/inbox/NextActionsView.tsx`
- `src/App.tsx` (lazy routes + RealtimeProvider)

## Out of scope
- SMS notifications, full RRULE recurrence parser, per-chair scheduling, redesign of Aligners visual language.
