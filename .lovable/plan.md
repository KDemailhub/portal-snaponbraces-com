## Production-Readiness Audit — findings & fixes

I ran a full sweep across the DB (linter, RLS, triggers), the 64 pages, 88 components, 30 edge functions, runtime console, and the prior plan log. Below is what I found and what I will do. Items are grouped by priority. No new modules are needed — the architecture is sound; the gaps are wiring polish, redundancy cleanup, missing seeds, a few real bugs, and one cross-module integration that is half-wired.

### A. Real bugs (must fix)

1. **`Function components cannot be given refs` warning on CommandHub** — surfaced live in console for `ContextChips` and `WidgetStack`. Caused by Radix `Slot`/Tooltip wrapping these function children. Fix by wrapping both component definitions in `React.forwardRef<HTMLDivElement, Props>` and forwarding to the root `<div>`. Silent today; becomes a hard error in React 19.
2. **`agent_alerts.role_scope` RLS gap** — Staff read policy uses `has_role(auth.uid(), role_scope)` which compares against an enum-typed role; if `role_scope` is ever stored with a non-canonical string (e.g. `"clinical"` vs `"doctor"`), reads silently return zero. Add a `CHECK (role_scope IN (...))` validation trigger and normalise the existing rows.
3. **`patient_id` indirection for shipments** — `event-dispatcher` already resolves project from `production_jobs.patient_id` for shipment events (good). But `notify_patient_doctor` for `shipment.delivered` still needs the `is_deleted=false` filter on the jobs lookup — a soft-deleted job currently leaks the patient context. Tiny one-line fix.
4. **`profiles_public` join in `PatientNotesLedger`** uses `created_by` from `patient_notes`; for trigger-inserted rows `created_by` is `NULL` (DB triggers don't carry `auth.uid()` in the chain everywhere). Add a fallback `actor_id` resolution via the source row (e.g. `clinical_findings.created_by`, `procedure_records.executed_by`, `invoices.created_by`) by extending the three triggers to populate `patient_notes.created_by` from the source row's owner column.

### B. Redundancy / dead code

5. `src/components/ConsentFormPrint.tsx` — already deleted (verified). No dangling imports.
6. `src/lib/state-change.ts` and `logStateChange` are imported in only 2 places; the `StateChangeEntity` union does not include `shipment` or `production_stage` even though those fire state transitions. Add the missing entity types and adopt `logStateChange` in 3 obvious sites (production stage transition, shipment cancel, invoice void) so the audit ledger + timeline + notification fan-out stays uniform.
7. **Two `ConsentFormEditor.tsx` mounting paths** (TreatmentPlanOptionsPanel + plan editor) call the same component with slightly different props. Confirm the props contract is consistent and remove the duplicated placeholder-replace logic that exists in both call sites — keep it inside the editor only.

### C. Missing seeds / config (production blockers for fresh tenants)

8. `clinical_codes` table — verify ICD-10 dental subset is seeded (you reported "icd10 codes seen is" was truncated last loop). I will confirm count and seed the standard 60-code dental subset (K00–K14) marked `is_common=true` if missing.
9. `event_reactions` table — confirm rows exist for: `treatment_plan.approved → create_production_job`, `treatment_plan.approved → notify_role(coordinator,production)`, `job.stage_changed → notify_patient_doctor` (for `dispatched`/`delivered`), `invoice.paid → notify_role(accounts)`, `invoice.created → notify_patient_doctor`, `case_request.submitted → notify_role(coordinator,sales)`. Seed any missing.
10. `email_templates` — confirm rows for the 6 transactional events (`appointment.confirmed`, `invoice.created`, `invoice.paid`, `shipment.dispatched`, `shipment.delivered`, `case_request.converted`). Seed any missing.

### D. Cross-module wiring gaps (the "vision" check)

The vision is **one relational ecosystem** where every action lands in the patient's ledger and triggers the right downstream events. Audit confirms:

- Findings → Plans → Procedures → Production → Dispatch → Billing → Ledger: **wired** end-to-end via triggers + `domain_events` + `event-dispatcher`.
- CRM (clinic/doctor/lab/company) → Project assignment: **wired** via `InlineEntityCreate` (just added).
- Consent → Plan → Findings (placeholders): **wired** (just added).
- Inbox/Journeys: **wired** via `get_my_inbox` RPC + `journeys` tables.

Two gaps:

11. **Billing → Ledger for receipts and credit notes** — `tg_invoice_to_note` only fires on invoice insert/status change. Receipts (`receipts` table) and credit overpayments (`invoices.credit_balance` increments) don't currently write to `patient_notes`. I'll extend the trigger family with `tg_receipt_to_note` and a small `tg_invoice_credit_to_note` so accounts and clinicians see "Receipt #R-0042 ₹2,500 received" and "Credit ₹500 retained" inline in the unified ledger.
12. **Procedure execution → Plan progress** — when every `procedure_records` row for a `treatment_plan_options.id` is `completed`, the plan option should auto-flip to `executed`. Currently manual. Add a trigger `tg_plan_option_complete_check` that runs on procedure status updates and flips the option, also emitting `treatment_plan_option.executed` so downstream (e.g. mark plan complete, send patient summary) can react.

### E. Polish / UX consistency

13. 48 stray `console.log/warn/error` calls in `src/` (excluding tests). Strip non-essential ones; keep `console.error` only inside `catch` blocks that already toast.
14. `PatientDetail.tsx` is 1,932 lines — no functional change needed, but worth flagging. I will not refactor in this pass (high risk for low reward); I'll only add a comment header that maps the tab order to the components for future maintainers.
15. `BillingList`, `ReceiptsList`, `ExpensesList` — verify all three open in view-only mode by default (matches `mem://features/billing-management/view-only-mode`). Add the same `?edit=1` gate where missing.

### F. Supabase linter (informational)

The linter reports 118 WARNs:
- 2 × "extension in public" — `pg_trgm`, `unaccent`. Standard for full-text search; safe to keep, will add to `@security-memory` so they stop being flagged.
- 116 × "SECURITY DEFINER function callable" — every RLS helper (`has_role`, `can_access_patient`, `can_access_entity`, `log_state_change`, etc.) is intentionally `SECURITY DEFINER` and callable by authenticated users; that is the correct pattern for row-level security helpers. Will document in `@security-memory` so they stop being re-surfaced.

No ERRORs; no missing-RLS issues; no overly-permissive policies.

### What I will change (file list)

Database (one migration):
- Extend `tg_invoice_to_note`; add `tg_receipt_to_note`, `tg_invoice_credit_to_note`, `tg_plan_option_complete_check`.
- Patch the 3 existing source triggers (`tg_finding_to_note`, `tg_procedure_to_note`, `tg_consent_to_note`) to populate `patient_notes.created_by` from the source row.
- Validation trigger on `agent_alerts.role_scope`; normalise existing rows.
- Idempotent seeds for `clinical_codes` (K00–K14 if absent), `event_reactions` (6 rows if absent), `email_templates` (6 rows if absent).

Code:
- `src/components/hub/ContextChips.tsx`, `src/components/hub/WidgetStack.tsx` → wrap in `forwardRef`.
- `supabase/functions/event-dispatcher/index.ts` → add `is_deleted=false` filter on shipment job lookup.
- `src/lib/state-change.ts` → extend union; adopt in production-stage, shipment-cancel, invoice-void call sites (3 small edits).
- `src/components/PatientNotesLedger.tsx` → display `created_by` author name (now reliably populated).
- `src/pages/BillingList.tsx`, `src/pages/ReceiptsList.tsx`, `src/pages/ExpensesList.tsx` → confirm/add `?edit=1` gate parity.
- Strip non-essential `console.*` calls (~30 lines across files).
- Update `@security-memory` to silence the 118 expected linter warns.

No new tables. No schema breaks. No UI re-architecture.
