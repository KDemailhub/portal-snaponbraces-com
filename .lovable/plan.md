## Revised production-readiness plan

This supersedes the current `.lovable/plan.md` because it only covers the earlier sidebar/portal/RBAC work and misses several end-to-end wiring issues now reported.

### 1. Stop users seeing other users’ case requests
**Goal:** case requests must be scoped server-side and client-side.

**Changes**
- Audit current `case_requests` RLS and replace any broad/legacy policies with strict access:
  - admin/coordinator/customer_agent/sales with required permission can view operational queues.
  - requester can view their own request.
  - assigned/linked clinic, doctor, lab, company, or patient-scope users can view matching cases.
  - users with no assignment must not see unrelated unconverted requests.
- Update `SubmittedCases.tsx` and sidebar counts to use the same scoped rules and avoid “fetch all then weak filter” behaviour.
- Add a safe empty state: “No case requests assigned to you” instead of leaking other rows.

### 2. Restore Projects navigation: grid/list should open actual projects, not case requests
**Goal:** clicking Projects in the navigation pane must show all accessible Projects in grid/list view, while Case Requests remains separate.

**Changes**
- Change the Projects grid icon from `/submitted-cases` to the proper Projects surface, likely `/dashboard` or `/patients/projects` depending on existing route availability.
- If no dedicated projects list route exists, convert the existing Dashboard project cards into a clear Projects view with list/grid toggle and filters.
- Keep “Case Requests” → `/submitted-cases`; keep “Projects” → project/patient list only.
- Ensure badge count uses accessible `patients/projects`, not case request count.

### 3. One tab per Project/patient, not many duplicate tabs
**Goal:** opening different plan/workbench subviews for the same Project should update one tab instead of creating many lower tabs.

**Changes**
- Update `useOpenTabs.tsx` tab identity normalization:
  - `/patient/:id?...` → one `patient:<id>` tab.
  - `/plan/:id?...` → one `plan:<id>` tab.
  - `/production/:id` / `/production/job/:id` → one `job:<id>` tab.
  - invoice routes → one `invoice:<id>` tab.
- When a normalized tab already exists, update its latest route/query so reopening returns to the latest sub-view.
- Do not dedupe unrelated module pages or different patients.

### 4. Plan approval → Send to Production with real aligner quantities
**Goal:** approved plans should have a clear handoff into production, including different upper/lower aligner counts.

**Changes**
- Add a single “Send to Production” action on approved/published plans.
- Extend the production creation helper to accept:
  - `upper_aligner_count`
  - `lower_aligner_count`
  - `arch_scope`
  - `treatment_plan_id`
  - `patient_id`
  - `case_request_id` when applicable
- Make creation idempotent: if a job already exists for the plan, navigate to it instead of creating duplicates.
- For aligner plans, link or create corresponding aligner tracking records so upper/lower counts are visible in the tracker.
- Add relational chips: Plan ↔ Production Job ↔ Project ↔ Aligner Tracking.

### 5. Production pipeline stages must correspond to real workflow steps
**Goal:** moving/bypassing production status should not silently do nothing; pipeline stages must represent actionable production steps.

**Current issue found**
- `PipelineKanban` only supports Next/Back one step.
- `ProductionJobEntry` route is reused for `/production/:id`, but direct status/stage changes may not write `production_stages` consistently.
- There are two concepts: `production_jobs.current_stage` and rows in `production_stages`; they can drift.

**Changes**
- Create one canonical stage model in `src/lib/production-stages.ts`:
  - Intake/Scan received
  - Design
  - Design approval
  - Printing
  - Thermoforming
  - Trimming
  - QC
  - Packing
  - Ready for Dispatch
  - Dispatched
  - Delivered/Completed
- Replace free status bypasses with a transition dialog that supports:
  - normal next step
  - send back with reason
  - authorized skip/bypass with mandatory reason
- Every transition must update both:
  - `production_jobs.current_stage/status`
  - `production_stages` lifecycle row/history
- If skipping stages, auto-mark skipped intermediate stages as `skipped` with reason so the audit trail explains what happened.
- Add visible feedback for invalid transitions instead of doing nothing.

### 6. Production Job → Invoice
**Goal:** users must know exactly how to invoice from production.

**Changes**
- Add “Create Invoice” / “Open Invoice” on production job detail, not just work-order case detail.
- Create invoice lines from job contents:
  - design-only line when job type is design
  - production line when manufacturing exists
  - upper aligner quantity line
  - lower aligner quantity line
  - extras/materials if selected
- Link invoice back to job and project through relational links.
- Prevent duplicate invoices unless user explicitly creates another invoice/partial invoice.

### 7. Expenses: item picker, unit price, quantity, currency, project linkage
**Goal:** expenses should model real project cost, not only a single amount.

**Changes**
- Add expense line items using existing expense presets:
  - item
  - qty
  - unit
  - unit price
  - currency
  - converted/base amount
- Allow invoice currency and expense currency to differ.
- Add manual exchange-rate field for non-base currency.
- Link expense to Project/patient and optionally to production job, invoice, vendor, or case request.
- Show project profitability: invoices, receipts, expenses, balance, margin.
- Keep current simple expense entry as a fast path but backed by one line item internally.

### 8. Case submission service dropdown counts and pricing wiring
**Goal:** selecting a service should update service name, pricing, and the small count/badge consistently.

**Changes**
- Recompute service counts from current visible/scoped case request data, not stale initial preset data.
- If counts represent number of selected service items in the current request, wire badge to `items` state.
- If counts represent past requests by service, wire badge to live `case_requests` counts and scope them by user access.
- Ensure pricing comes from the selected preset and updates qty/rate/order summary immediately.

### 9. PlanEditor/workbench: remove duplicated edit/save/publish controls
**Goal:** one obvious edit model, no hidden footer behind mobile bottom bar.

**Changes**
- Keep a single sticky top action bar for Edit, Save, Discard, Publish, Send to Production.
- Remove duplicated lower fixed Save/Publish footer or make it mobile-only with safe-area/bottom-nav offset.
- Remove repeated section-level edit controls where they duplicate global edit mode.
- For read-only users, show only View/Share/History actions.
- Keep unsaved-change protection and prevent accidental publish.

### 10. Clinical findings/plans/execution manual entry
**Goal:** voice mode is optional, not required.

**Changes**
- Add visible “Add manually” action to Findings, Plans, and Execution surfaces.
- Use existing forms/dialogs where present; create lightweight dialogs where missing.
- Voice capture remains secondary.
- Manual entries must emit the same domain events and realtime updates as voice-created entries.

### 11. Patient Companion: mobile-first, aligner-forward, actually changed
**Goal:** patient link should feel like a companion, not an internal tab-heavy dashboard.

**Changes**
- Replace the current many-tab interface with three mobile sections:
  - Today: next action, aligner tracker summary, next appointment, unpaid/unsigned items.
  - My Care: appointments, plans, procedures, notes, progress photos.
  - Docs & Money: consents, invoices, receipts.
- Add a prominent aligner card:
  - current upper/lower aligner
  - total upper/lower aligners
  - due date
  - Confirm change CTA
  - missed/overdue indicator
  - link to full tracker
- Add mobile bottom navigation for Today / My Care / Docs.
- Desktop can retain compact tabs, but aligner tracking must be first-viewport visible.
- Use patient-facing language; hide admin/lab wording.

### 12. Patient Companion updates → staff notifications and realtime
**Goal:** appointment requests and other patient actions should notify the right staff.

**Changes**
- For patient appointment request/reschedule/cancel:
  - create/update appointment
  - emit domain event
  - create in-app notification for assigned doctor, clinic coordinator, and admin/coordinator fallback
  - optionally enqueue email when notification settings allow
- Audit and fix the same path for:
  - progress photo upload
  - aligner confirmation
  - consent signed
  - patient message/comment
  - invoice/receipt acknowledgement if present
- Ensure staff screens subscribe to affected tables/events so updates appear without refresh.

### 13. RBAC and settings integration
**Goal:** new functionality must be controllable without hardcoded role checks.

**Changes**
- Add missing permission resources for:
  - case_requests.view.assigned / view.all
  - projects.view.assigned / view.all
  - production.transition.next / transition.skip / transition.rollback / invoice
  - aligner.confirm.self / manage
  - appointments.request.self / manage
  - expenses.create.project / view.project / manage.currency
  - clinical.create.manual
- Seed sensible defaults for admin, coordinator, doctor, clinic, lab, production, dispatch, accounts, patient.
- Wire UI checks through `usePermissions` / `<Can>` instead of scattered `isAdmin` checks.
- Add settings toggles/default presets where the workflow needs configurable values: base currency, default production stages, default expense items, notification recipients.

### 14. Verification checklist
- Lab/clinic impersonation: only assigned case requests and projects visible.
- Projects nav: Projects opens project list/grid; Case Requests opens requests; no cross-over.
- Approved aligner plan: Send to Production creates one job with separate upper/lower counts and aligner tracking link.
- Production transitions: Next, Back, Skip all show feedback and write lifecycle history.
- Production job: Create Invoice produces linked draft invoice lines.
- Expense: add preset item with qty/unit price/currency and link to project.
- Plan editor: one edit/save/publish surface; no bottom overlap on mobile.
- Clinical: manual finding/plan/execution entry works without voice.
- Patient companion mobile: Today view shows aligner tracker prominently.
- Patient appointment request: staff notification appears and appointment list updates.
- No duplicate tabs for same Project/patient.

### Technical files likely touched
- `src/components/Sidebar.tsx`
- `src/hooks/useOpenTabs.tsx`
- `src/pages/SubmittedCases.tsx`
- `src/pages/CaseSubmission.tsx`
- `src/pages/PlanEditor.tsx`
- `src/pages/ProductionDashboard.tsx`
- `src/pages/ProductionJobEntry.tsx`
- `src/pages/WorkOrderDetail.tsx`
- `src/pages/ExpensesList.tsx`
- `src/pages/PatientPortal.tsx`
- clinical components under `src/components/clinical/`
- aligner components under `src/components/aligner/`
- `src/lib/production-jobs.ts`
- new shared production stage helper
- billing/notification helpers
- database migrations for RLS, production counts/stages, expense line items/currency, permission resources, and notification events

### Rollout order
1. Security first: case request/project visibility and RLS.
2. Navigation and duplicate tab fixes.
3. Production stage lifecycle and plan-to-production handoff.
4. Production-to-invoice and expenses/currency enhancements.
5. Patient companion and notification wiring.
6. RBAC/settings cleanup and final regression checks.