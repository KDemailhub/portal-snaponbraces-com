# Module health report (report only — no fixes applied)

Verified from live SQL + authenticated RPC calls + a signed-in browser session.

## 1. Page render + primary action

All 12 module pages returned HTTP 200 with zero console errors in a signed-in session:
/billing, /billing/receipts, /billing/expenses, /billing/estimates, /finance,
/finance/ledger, /finance/rate-cards, /production, /dispatch, /inventory,
/analytics/vendors, /admin/data-quality.

Note: guessed paths /receipts, /expenses, /vendors, /vendor-performance,
/contribution-ledger, /financial, /estimates all 404 — real paths are the ones above.
Anything (docs, emails, links) pointing at the old paths is dead.

## 2. Reconciliation numbers

| Check | Result |
| --- | --- |
| invoice_reconciliation_report() drift | 2 rows only, both drafts: TEST-EST-001 drift 45,000; TEST-INV-DRAFT drift 12,000. No issued/paid drift. |
| paid invoices with is_locked=false | 0 of 67 paid (107 invoices total) |
| credit_lots issued vs remaining | 2 lots, original 93.34, remaining 93.34, no negatives, none over-remaining |
| contribution_claims by state | void 5, shadow 1 — 0 live |
| vendor_orders by status | 0 rows before test; 0 after cleanup |
| inventory_items negative current_stock | 0 |
| production_jobs with no valid stage | 0 (22 jobs: queued 17, delivered 2, design 1, design approval 1, dispatched 1) |

## 3. Self-tests (authenticated RPC)

| Self-test | Result |
| --- | --- |
| invoice_transition_selftest | PASS — all legal/illegal transitions behaved, 0 scratch rows |
| credit_note_selftest | PASS — over-credit, draft, immutability, hand-written bypass all refused |
| identity_writes_selftest | PASS — patients, appointments, case requests, assignments, resolver |
| credit_lot_selftest | PASS |
| bill_procedures_selftest | PASS — bill once, no double-bill, rebill blocked, attribution enforced |
| plan_estimate_selftest | PASS — duplicate draft blocked, sent estimate untouched |
| lock_backfill_selftest | PASS |
| circle_turn1_selftest | PASS — incl. patient circle membership still disabled |

## 4. ZZ TEST vendor + expense lifecycle (created, exercised, removed)

Created ZZ TEST Vendor entity + one vendor order on an existing device lot.

- Order created as **ready_to_send**, NOT email_sent. Confirmed.
- Auto-expense trigger created a linked expense (1,234.56 INR, category
  production_outsource, billable) and stored expense_id on the order. Confirmed.
- Walked email_sent → acknowledged → in_production → shipped_by_vendor, then
  mark_vendor_received() RPC: order status = received, and the device lot snapped
  to ready_dispatch. Confirmed.
- v_vendor_performance picked it up: total_orders 1, received 1, acknowledged 1,
  on_time 100%, spend 1,234.56. Confirmed — this closes the unproven vendor item.
- Duplicate expense insert was refused by the duplicate guard.
- Cleanup proved: vendor_orders 0, expenses back to 4, vendor entities back to 1.

## 5. Broken things found (NOT fixed — awaiting order)

1. **tg_vendor_order_autoexpense references expenses.updated_at, which does not
   exist.** Setting a vendor order's cost back to 0 raises
   `column "updated_at" of relation "expenses" does not exist` and the whole
   update fails. So a user cannot clear or zero out a vendor order cost.
   Severity: high, money path.
2. **Cross-currency expenses are booked 1:1.** fx_rate is 1.000000 on every row,
   including rows where currency=INR and base_currency=USD (2 of 4 live rows).
   amount_base therefore equals amount, so any non-base-currency spend is wrong
   in the financial ledger. Severity: high, reporting correctness.
3. **Two leftover test invoices** (TEST-EST-001, TEST-INV-DRAFT) are the only
   reconciliation drift; both drafts, zero balance, no invoice number.
4. **Three leftover ZZ TEST entities from 15 Aug** remain: ZZ TEST Northgate
   Dental Clinic (clinic), ZZ TEST Dr. Doctor (doctor), ZZ TEST Apex Dental Lab
   (lab). Not mine; created in an earlier turn.
5. Untestable by data volume: shipments 0 rows, production_batches 0 rows —
   dispatch/batch pages render but their primary actions have never run on data.

## 6. Dropdown audit — all 74 files importing components/ui/select

`src/components/ui/select.tsx` has no search primitive. Only three searchable
pickers exist today: ServicePickerCombobox, ProcedurePickerCombobox, CommandPalette.

"static" = literal <SelectItem> count; "dyn" = data-driven .map() lists (real
option count = row count, so these can exceed 8 at runtime).

| File | static | dyn | has search |
| --- | --- | --- | --- |
| src/pages/FinanceRateCards.tsx | 29 | 5 | no |
| src/pages/PresetForms.tsx | 26 | 7 | no |
| src/pages/Billing.tsx | 26 | 6 | no |
| src/pages/BillingList.tsx | 21 | 5 | no |
| src/pages/PatientDetail.tsx | 18 | 5 | no |
| src/pages/CaseSubmission.tsx | 15 | 6 | yes (service picker only) |
| src/pages/Dashboard.tsx | 15 | 3 | no |
| src/components/clinical/DentalHistoryForm.tsx | 15 | 0 | no |
| src/components/clinical/MedicalHistoryForm.tsx | 14 | 1 | no |
| src/pages/AppointmentCalendar.tsx | 13 | 1 | no |
| src/pages/GlobalKanban.tsx | 13 | 1 | no |
| src/pages/SubmittedCases.tsx | 13 | 0 | no |
| src/components/hub/AlignerManageWidget.tsx | 12 | 4 | no |
| src/components/hub/AlignerStartWidget.tsx | 10 | 4 | no |
| src/pages/PlanEditor.tsx | 10 | 2 | no |
| src/pages/UserDashboard.tsx | 10 | 0 | no |
| src/pages/ClientDashboard.tsx | 10 | 0 | no |
| src/pages/ProductionDashboard.tsx | 9 | 0 | no |
| src/pages/Inventory.tsx | 8 | 3 | no |
| src/pages/ToolsLibrary.tsx | 8 | 1 | no |
| src/components/CreateUserDialog.tsx | 7 | 2 | no |
| src/pages/CaseGraph.tsx | 7 | 0 | no |
| src/pages/ExpensesList.tsx | 6 | 5 | no |
| src/pages/Storefront.tsx | 6 | 2 | no |
| src/components/knowledge/KbLexiconManager.tsx | 6 | 2 | no |
| src/pages/ReceiptsList.tsx | 6 | 0 | no |
| src/components/admin/BrandingCard.tsx | 6 | 0 | no |
| src/components/quick-capture/AttachToDialog.tsx | 5 | 5 | no |
| src/components/organisations/ProvisionMemberDialog.tsx | 5 | 4 | no |
| src/pages/ProductionJobEntry.tsx | 4 | 4 | no |
| src/components/preset/ItemSpecEditor.tsx | 4 | 3 | no |
| src/pages/AuditLogs.tsx | 4 | 1 | no |
| src/pages/PatientPortal.tsx | 4 | 1 | no |
| src/components/organisations/NewOrganisationDialog.tsx | 4 | 1 | no |
| src/pages/Analytics.tsx | 4 | 0 | no |
| src/components/production/ShipmentsPanel.tsx | 4 | 0 | no |
| src/components/clinical/VoiceClinicalCapture.tsx | 4 | 0 | no |
| src/components/admin/EntityMembershipCard.tsx | 3 | 3 | no |
| src/components/organisations/AssignmentEditorDialog.tsx | 3 | 3 | no |
| src/pages/ConsentForms.tsx | 3 | 3 | no |
| src/components/AssetPickerDialog.tsx | 3 | 2 | no |
| src/pages/ProcedureExecution.tsx | 3 | 2 | no |
| src/pages/AdminVisualGuides.tsx | 3 | 2 | no |
| src/components/preset/FormBuilder.tsx | 3 | 2 | no |
| src/components/clinical/ConsentFormEditor.tsx | 3 | 2 | no |
| src/pages/GlobalAssets.tsx | 3 | 2 | no |
| src/components/circles/CirclesTab.tsx | 3 | 2 | no |
| src/components/clinical/ClinicalFindingsPanel.tsx | 3 | 0 | no |
| src/pages/TeamManagement.tsx | 2 | 2 | no |
| src/pages/Profile.tsx | 2 | 2 | no |
| src/pages/Auth.tsx | 2 | 2 | no |
| src/components/lots/LotFinancialsBadge.tsx | 2 | 2 | no |
| src/components/auth/RequestAccessForm.tsx | 2 | 2 | no |
| src/components/hub/ReportBuilderWidget.tsx | 2 | 1 | no |
| src/pages/WorkOrderDetail.tsx | 1 | 1 | no |
| src/components/FilePreviewModal.tsx | 1 | 1 | no |
| src/components/StatusMarker.tsx | 1 | 1 | no |
| src/pages/AdminSignupRequests.tsx | 1 | 1 | no |
| src/pages/AdminRolePermissions.tsx | 1 | 1 | no |
| src/components/ToothChartSelector.tsx | 1 | 1 | no |
| src/pages/AdminKnowledgeBase.tsx | 1 | 1 | no |
| src/pages/AdminIdentity.tsx | 1 | 1 | no |
| src/components/lots/VendorTrackingPanel.tsx | 1 | 1 | no |
| src/components/lots/OutsourceDialog.tsx | 1 | 1 | no |
| src/components/form/BuilderForm.tsx | 1 | 1 | no |
| src/pages/NotificationSettings.tsx | 1 | 1 | no |
| src/components/clinical/TreatmentPlanOptionsPanel.tsx | 1 | 1 | no |
| src/components/inventory/ProcedureBOMDialog.tsx | 1 | 1 | no |
| src/components/organisations/OrgRoleDialog.tsx | 1 | 1 | no |
| src/components/organisations/OrgProfileEditor.tsx | 1 | 1 | no |
| src/pages/EstimateBuilder.tsx | 1 | 1 | no |
| src/components/billing/RecordPaymentDialog.tsx | 1 | 1 | no |
| src/components/case-submission/CaseItemEditor.tsx | 1 | 0 | no |
| src/pages/CRMHub.tsx | 0 | 0 | no |

Conversion candidates (>8 options today): 18 files by static count, plus every
"dyn" file whose data source can exceed 8 rows — entities, presets, catalogue,
recipients, assignment targets, templates. Plan: one shared SearchableSelect
built on the existing command primitive, a lint guard that fails when a select
with >8 static options skips it, then convert in batches starting with the 18.

## 7. Magic link — confirmed design (not built)

Server-side gate: the request handler looks the email up, reads ALL roles, and
refuses with "password required" if any role is staff or admin.
Most-restrictive-wins: a doctor who is also an admin gets no magic link.
UI absence is never the gate.
