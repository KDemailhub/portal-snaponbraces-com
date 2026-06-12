# Phase 2 — Clinical Flow + Billing-in-Context + Notification Wiring

## 1. Remove the Clinical Ledger Rail
- Drop `<PatientLedgerRail>` from `PatientDetail.tsx` (Procedures tab grid collapses to single column).
- Keep the component file but unused (will be removed after final review).

## 2. Merge "Execution" and "Reconciliation Ledger" → single sub-header "Procedures & Ledger"
In `ClinicalWorkflowPanel.tsx`:
- Replace the two separate sections with one unified panel titled **Procedures & Ledger**.
- Two ways to add a billable row, both inline in this panel:
  1. **From an existing plan** — picker lists pending plan procedures; click → executes + queues for bill.
  2. **Ad-hoc entry** (for follow-ups, no plan/finding needed) — inline row: procedure preset picker + qty + fee + free-text note → adds to ledger and marks as executed.
- Each ledger row shows: procedure, qty, fee, status chip (executed / billed / invoiced), note, and a "Send to Invoicing" action that creates a DRAFT invoice (reuses Phase 1 `awaiting_reception` path).
- Findings and Plans remain as separate sibling sub-headers — no change.

## 3. Billing context inside Clinical (without a sidebar)
- Add a compact **Billing strip** at the top of the merged "Procedures & Ledger" header: total billed, total paid, balance due, # open invoices — clickable to `/billing?patient=...`.
- Each existing invoice for the patient appears as a one-line row directly under the strip with:
  - Invoice #, total, balance, status badge
  - **Kebab menu** with: View · Edit · Record Payment · Print · Delete (filtered by RBAC, see §4)
- Reuses `RecordPaymentDialog` (Phase 1).

## 4. RBAC for billing actions (clinical + billing list)
Centralise in a new helper `src/lib/billing-permissions.ts` so both `BillingList.tsx` and the new clinical strip use one source of truth.

| Action | Allowed roles |
|---|---|
| View invoice | admin, accounts, receptionist, coordinator, doctor (own patients), clinic, customer_agent |
| Edit invoice | admin, accounts, receptionist |
| Record payment | admin, accounts, receptionist |
| Delete invoice | admin, accounts |
| Print | anyone who can view |
| Send to Invoicing (clinician) | admin, doctor, coordinator, customer_agent |

Implementation:
- Helper exposes `canViewInvoice(role)`, `canRecordPayment(role)`, `canEditInvoice(role)`, `canDeleteInvoice(role)`, `canForwardToInvoicing(role)`.
- Kebab menu items conditionally rendered. Buttons disabled with tooltip when blocked.
- RLS already enforces on the server; this is the UX layer.

## 5. Notification tabs — fix Billing and audit the rest
File: `src/pages/Notifications.tsx`.
- Current logic filters by `title.toLowerCase().includes('invoice'|'payment')`, but most billing notifications come through templates whose titles say things like "New Receipt", "Draft for Invoicing", "Expense recorded". The string-match approach is brittle.
- Switch tab filtering to event-type / link-based matching:
  - **Cases**: link starts with `/patient/`, `/case/`, `/cases`, or title contains case/plan/phase
  - **Billing**: link starts with `/billing` / `/patient-ledger` / `/receipts` / `/expenses`, OR title matches `invoice|receipt|payment|expense|refund|credit|bill`
  - **Messages**: link contains `/messages` or title matches `remark|mention|message|reply`
  - **Unread**: unchanged
- Add a small unit-style sanity log when tab is empty but unread > 0, so future template additions don't silently break.

## 6. Files to touch
- `src/pages/PatientDetail.tsx` — remove ledger rail.
- `src/components/clinical/ClinicalWorkflowPanel.tsx` — merge sections, add billing strip + invoice rows + ad-hoc procedure entry + plan-pending picker.
- `src/components/clinical/ProcedureExecutionInline.tsx` — extract/expose ad-hoc add path so the new combined panel reuses it.
- `src/lib/billing-permissions.ts` — NEW.
- `src/pages/BillingList.tsx` — replace inline role checks with helper.
- `src/components/billing/RecordPaymentDialog.tsx` — gate behind `canRecordPayment`.
- `src/pages/Notifications.tsx` — link/keyword based tab filtering.

## Out of scope (Phase 3 candidates)
- Visit container (ICD-10 multi-select header)
- Place-of-supply auto-resolve
- PlanEditor money-field audit pass
- Mobile redesign (mobile keeps current stacked tabs)

## Risks / Notes
- No DB migration needed; reuses `invoices.awaiting_reception` from Phase 1.
- Realtime: existing invoice subscriptions already cover the new strip — no new channels.
- Role gating is UX only; RLS remains the security boundary.
