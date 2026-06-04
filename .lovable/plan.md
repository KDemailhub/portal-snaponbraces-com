# Full-App Audit — Findings & Top-Fix Plan

Four parallel deep-dives ran across the codebase: **Clinical Correctness**, **Ops & Workflow Wiring**, **Security/RBAC/Edge Functions**, and **Code Quality & UX Wiring**. This plan summarizes the report and proposes a focused build-mode plan for the highest-impact fixes.

---

## A. Headline (read this if nothing else)

The platform is structurally sound — RBAC is data-driven, the patient/project spine is consistent, realtime exists in critical places — but it has accumulated **8 issues with real patient-data or trust impact** that should be fixed before further feature work:

1. **Google OAuth gate is bypassable** — any Google account can land in the app on the redirect callback (the pre-registration check never runs).
2. **Impersonation is fully client-trusted** — anyone who can flip a hook flag (or who has the `settings.administer` perm) becomes admin in-session.
3. **Public shared report endpoint has no rate limiting** — bot enumeration of patient share tokens is open.
4. **Left-side IPR values silently render as 0** in `LinearIPRDiagram` (right side of arch only is correct). Clinically wrong — could under-prescribe IPR.
5. **GlobalKanban "Design" board column IDs don't match production_jobs stage values** — board always renders empty; staff think pipeline is idle.
6. **GlobalKanban "Dispatch" board mutates wrong table** — drag updates `production_jobs.current_stage` instead of `shipments.status`.
7. **Booking approve/reject & appointment counter-propose send NO notification** to the patient — silent state changes.
8. **Mobile "New Project" button navigates to a non-existent route** (`/patient/new`) — broken core entry point on phones.

Plus 60+ Medium/Low issues across realtime gaps, missing RBAC guards, duplicated pages, uncapped queries, missing validation, date-locale leaks, and dental-domain accuracy items.

---

## B. Findings by Severity (consolidated)

### 🔴 Critical (8)

| # | Area | File:Line | Issue | Impact |
|---|---|---|---|---|
| 1 | Auth | `src/pages/Auth.tsx:116` | Google OAuth pre-reg check sits *after* the redirect — never runs on callback. | Anyone with a Google account bypasses the "pre-registered users only" gate. |
| 2 | Auth | `src/hooks/useImpersonation.tsx:27` | `startImpersonation` is pure client state; no server verification, no audit. | Self-promote to admin in the session; `usePermissions` then returns `['*']`. |
| 3 | Share | `supabase/functions/get-shared-report/index.ts` | No rate limit on public unauth endpoint. | Token enumeration / brute-force / data scraping. |
| 4 | Clinical | `src/lib/csv-parser.ts:221` | `getContactIPR` always uses `Am`/`Bd` — only correct for right of midline. | All left-arch IPR contacts show 0 in `LinearIPRDiagram`. |
| 5 | Ops | `src/lib/workflow-lanes.ts:57` vs `ProductionDashboard.tsx:40` | Design-lane column IDs (`awaiting_brief`, `in_design`…) don't exist in `production_jobs.current_stage`. | Design Kanban always empty. |
| 6 | Ops | `src/lib/workflow-lanes.ts:82` | Dispatch lane targets `production_jobs.current_stage` instead of `shipments.status`. | Drag-drop in Dispatch board corrupts wrong column. |
| 7 | Nav | `src/components/BottomNav.tsx:135` | "New Project" → `/patient/new` (route doesn't exist). | Mobile users get NotFound on the primary CTA. |
| 8 | Perf/Data | `CommunicationHub.tsx:82`, `UserMultiPicker.tsx:41` | Unbounded `select()` on `profiles_public`/`user_roles`/`user_assignments`. | Silently truncates at 1000 rows; org-grade scale bug. |

### 🟠 High (≈18)

- **Billing integrity**: `GlobalKanban.tsx:241` raw `invoices.insert` bypasses billing service (no dup check, no audit, no event); `WorkOrderDetail.tsx:74` "Generate Invoice" force-creates duplicates; `case-conversion.ts:334` skips invoice when all line rates are 0.
- **Notifications missing on critical transitions**: `booking-request-decide` (approve/reject), `appointment-change-decide` (propose_new path), `GlobalKanban` case status updates.
- **Realtime gaps** (silent-stale screens): `SubmittedCases`, `ProductionDashboard`, `GlobalKanban`, `BillingList`, `Inventory`.
- **RBAC**: `ReceiptsList`/`ExpensesList` block the `accounts` role behind `isAdmin`; `WorkOrderDetail.tsx:155` status select gated on admin only (coordinator blocked); `TeamManagement` impersonation only checks `settings.administer`.
- **Edge function**: `booking-link-generate` has no Zod schema; `parse-document` uses service-role client to verify user JWT; `config.toml` missing explicit `verify_jwt = false` for `booking-link-resolve`, `booking-request-submit`, `aligner-confirm-token` (gateway may 401 them).
- **Clinical CSV**: `countStages` returns 1 for combined CSVs (single "Total" row); `detectExtractions` false-positives non-moving anchor teeth as extracted.
- **Nav gaps**: `/analytics/vendors` and `/admin/share-audit` routes exist but have no sidebar/nav entry — effectively dead.
- **Code-quality**: 2 date `toLocaleString()` calls without locale (breaks DD/MM/YYYY policy); `RouteErrorBoundary` exported but used nowhere; duplicate `Unsubscribe`/`EmailUnsubscribe` pages; `CaseGraph` registered at two routes; deprecated `DoctorDashboard`/`ClientDashboard`/`UserDashboard` still on disk; `view_full` chip routes to `/`; `Billing` line-item inputs have no validation.

### 🟡 Medium (≈25)

Stage-detection substring match (`careflow-stages.ts:132` "design" matches "design_approval"); hardcoded 14-day SLA in Kanban ignoring per-stage SLA; missing domain events on `markReceived`/`handoverLot`; production stage list duplicated in 2 files; CORS `*` on authenticated edge functions; `sendNotification` serial loop (N+1 latency); `notify()` double-dispatch when role + patientId both set; `applyPresetSections` silently drops `tooth_chart`; plan-preset linked via `description` field (fragile); `FeasibilityCard` substring color logic; multiple mobile overflow gaps (Billing line-items, PlanEditor aligner grid, GlobalKanban columns); `ProductionDashboard` KPI grid uses invalid Tailwind class `grid n md:n`; `useActionCenter` sequential awaits with no per-source isolation.

### 🔵 Low (≈15)

Telemetry on uncapped queries; SMS notification coverage in lint; `aligner_manage` chip missing; `view_full` dead-end toast; sort-order band collision risk in PlanEditor; UTF-16 BOM sniffing in CSV reader; FeasibilityCard "O/C Stages" cryptic label; `e2e-lifecycle-harness` gated on service-role key; etc.

Full per-item file:line tables are in the four sub-agent reports above this plan.

---

## C. Top-10 Fix Plan (build-mode)

Implement in this order — each item is independent, small, and surgical. Total scope ~10 files touched.

### Phase 1 — Security & Trust (must-do, hours)

**1. Move Google OAuth pre-registration gate into `onAuthStateChange`**
- File: `src/hooks/useAuth.tsx` (and remove dead check in `src/pages/Auth.tsx:116`)
- After `SIGNED_IN` event, if user has no row in `profiles`, immediately `signOut()` and surface a toast "Account not pre-registered."

**2. Harden impersonation**
- File: `src/hooks/useImpersonation.tsx` + new edge function `impersonate-start`
- `startImpersonation` calls an edge function that (a) verifies caller is `admin`, (b) writes an `audit_logs` row, (c) returns a signed/short payload. The hook trusts only that payload.

**3. Rate-limit `get-shared-report`**
- File: `supabase/functions/get-shared-report/index.ts`
- Use existing `checkRateLimit` from `_shared/rate-limit.ts` keyed by IP hash + share token (30/min/IP, 200/hr/token).

**4. Fix `verify_jwt` mismatch in `config.toml`**
- File: `supabase/config.toml`
- Add explicit blocks: `[functions.booking-link-resolve]`, `[functions.booking-request-submit]`, `[functions.aligner-confirm-token]` each with `verify_jwt = false`.

### Phase 2 — Clinical & Ops Correctness

**5. Fix left-arch IPR in `getContactIPR`**
- File: `src/lib/csv-parser.ts:221`
- Mirror the branch logic from `IPRQuadrantDiagram.tsx:69-71`: if `i > midlineIdx` use `${toothA}d` + `${toothB}m`. Add a unit test in `src/test/`.

**6. Reconcile workflow-lanes with real DB stage values**
- File: `src/lib/workflow-lanes.ts`
- (a) Replace design column IDs with values from `ProductionDashboard.ALL_STAGE_LABELS`. (b) Change dispatch lane `table` → `'shipments'`, `statusField` → `'status'`. (c) Extract canonical stage list to `src/lib/production-stages.ts` and import in both places.

**7. Add notifications on booking + appointment-change decisions**
- Files: `supabase/functions/booking-request-decide/index.ts`, `supabase/functions/appointment-change-decide/index.ts`
- After update, `admin.rpc('emit_event', { _event_type: 'booking.approved' | 'booking.rejected' | 'appointment.change_counter_proposed', _patient_id, _payload })`. Templates auto-fan-out via existing dispatcher.

### Phase 3 — Wiring & Realtime

**8. Fix broken mobile "New Project" + add missing nav entries**
- Files: `src/components/BottomNav.tsx:135` → `/case-submission`. Add nav-catalogue entries for `/analytics/vendors` and `/admin/share-audit` in `src/lib/nav-catalogue.ts`.

**9. Stop billing-bypass in GlobalKanban + add realtime to four hot lists**
- File: `src/pages/GlobalKanban.tsx:241,280` — route through `svcCreateInvoice` and `updateCaseStatus`.
- Add `supabase.channel(...).on('postgres_changes', …)` to `SubmittedCases`, `ProductionDashboard`, `GlobalKanban`, `BillingList` (mirror pattern from `AppointmentCalendar.tsx:121`).

**10. Cap the top unbounded queries + fix locale leaks**
- Files: `CommunicationHub.tsx:82`, `UserMultiPicker.tsx:41`, `WorkflowKanban.tsx:93,131,172`, `ProcedureExecutionInline.tsx:69`, `PermissionMatrixDialog.tsx:117` — wrap with `capped()` or add `.limit(200)`.
- Files: `PatientAlignersTab.tsx:61`, `ShareBookingLinkDialog.tsx:146` — pin locale to `'en-GB'` (or use `formatProjectDateTime`).

---

## D. What I am intentionally NOT proposing right now

- Deleting `DoctorDashboard`/`ClientDashboard`/`UserDashboard` files: dead code, but harmless and a separate cleanup PR.
- Merging `Unsubscribe`/`EmailUnsubscribe` — needs product call on which is canonical.
- Rewriting the SLA model — Medium-priority refactor, deserves its own design pass.
- Migrating `assignment_value` from display names to UUIDs (`access-control.ts`) — schema migration; do it as a dedicated effort with data backfill.

---

## E. Why this order

Security items (1–4) are the only findings with **trust/PHI implications** — they go first regardless of effort. Clinical IPR (5) is the only item that could change a **clinician's treatment decision**, so it ranks next. Items 6–7 are silent **data corruption / silent comms** failures users won't notice until something goes wrong. Items 8–10 are visible UX/stability wins that unblock daily users on mobile and at scale.

After this plan ships, the remaining Medium/Low items become a healthy backlog rather than risk debt.

---

Approve this plan and I'll execute items 1–10 in build mode, or tell me which subset to do first.
