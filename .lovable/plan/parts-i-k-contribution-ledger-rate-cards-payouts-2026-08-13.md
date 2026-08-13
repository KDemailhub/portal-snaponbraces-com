# Parts I + K — Contribution Ledger, Rate Cards, Payouts

## 0. One thing I could not do

The iNEO Network OS project (`306817a8-…`) is **not reachable from this workspace** — cross-project tools returned "no project matching … is accessible". So I have not read its `finance-state-machine.ts`, `finance-ops.functions.ts`, `case-financials.functions.ts` or `docs/architecture.md`. Everything below is designed from the rules you spelled out (frozen rates, accrual on cleared cash delta, negative counter-entries, identity+rate snapshot, effective-dated layers). If you want the actual iNEO code as the reference, either add that project to this workspace or paste those four files.

## 1. Verified current state (queries run this turn)


| Fact                                                                  | Evidence                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A8 money types are done                                               | every money column in `invoices`, `receipts`, `procedure_records`, `expenses`, `case_request_items`, `products` is `numeric(14,2)`; quantities `numeric(14,3)`; fx `numeric(14,6)`                                                                                                                                                                       |
| Services catalogue already exists, in `presets`                       | 940 presets: 323 `procedure`, 22 `service`, plus `icd10`/`terminology`; columns `unit_price`, `fee_usd`, `tax_rate`, `code`. `clinical_codes` is **empty (0 rows)**, so it is not the catalogue                                                                                                                                                          |
| No fee schedule, ledger, payout, claim, wallet or credit table exists | `information_schema` search for `service                                                                                                                                                                                                                                                                                                                 |
| Consultant↔clinic linkage does **not** exist yet in data              | `entity_affiliations` 0 rows, `entity_users` 0 rows (tables created in Part J, unpopulated). `settings_entities`: 5 clinic, 7 doctor, 1 lab                                                                                                                                                                                                              |
| Procedures are not linked to an identity                              | `procedure_records`: 6 rows, 6 with `provider_id` (auth user), **0 with `performed_by_entity_id**`, 3 of 6 with `invoice_id`, 6 with `fee`                                                                                                                                                                                                               |
| Part J fallback flag has no row                                       | `app_settings` is **empty (0 rows)**, so `identity_name_fallback` is running on the function's built-in default; 3 review-queue items still open                                                                                                                                                                                                         |
| Invoice statuses are set client-side, no transition table             | `RecordPaymentDialog.tsx:77-89` computes `newStatus`/`balance_due`/`is_locked` in the browser and passes them to `recordReceipt`; `Billing.tsx:709` sets `is_locked` directly; `estimates.ts:109/139/285`, `estimate-decide.server.ts:104/122`, `case-conversion.ts:250/403`, `WorkOrderDetail.tsx:80`, `GlobalKanban.tsx:258` all write status literals |
| Immutability is not enforced                                          | 63 invoices are `paid` but **0 rows have `is_locked = true**`                                                                                                                                                                                                                                                                                            |
| Payments are not clamped — apparently on purpose                      | `RecordPaymentDialog.tsx:78-79` keeps a negative balance as "credit"; `Billing.tsx:1142` renders it as `… credit`. Matches the existing credit-tracking behaviour                                                                                                                                                                                        |
| Job costing has no input data yet                                     | `expenses` with `production_job_id`: **0**; `inventory_transactions` with `job_id`: **0**                                                                                                                                                                                                                                                                |
| Test runner is available                                              | `vitest run` wired as `npm test`; no finance test files exist                                                                                                                                                                                                                                                                                            |


Statuses in use: paid 63, sent 21, draft 6, rejected 2, overdue 1, partially_paid 1, approved 1 (95 invoices, 70 receipts, 156,551.09 collected).

## 2. Flags before I change anything

1. **Overpayment as credit looks deliberate**, and I3's "receipt may never exceed outstanding" would remove it. I will not clamp until you confirm. Proposal: keep overpayment allowed, but route the excess into the credit wallet as a lot instead of leaving a negative `balance_due`.
2. `**approved` and `rejected` on invoices** are not in `src/types.ts:105` (`draft|sent|partially_paid|paid|overdue|cancelled`). Estimate statuses leaked onto invoices. Confirm before I fold them into the transition table.
3. **Four-eyes verification: your role set does not support it today** — `user_roles` holds only admin, clinic, coordinator, doctor, lab. A separate verifier needs a second person with a non-doctor role on every case; in a small clinic that is one extra click for the same person or a stalled queue. My recommendation: make it **off by default, per-organisation opt-in**, and never required for the creator to also be the verifier when only one qualifying user exists.

## 3. The build — one ledger, not three features

Parts I and K collapse into the same engine. Nothing here modifies an existing invoice, receipt or procedure row.

**Additive (safe, shadow-mode):**

- `fee_schedules` / `fee_schedule_lines` — effective-dated, three layers: standard per service, negotiated per clinic/payer, claim rate per service per party. Resolution is always "rate live on the line's own date".
- `contribution_claims` — one row per claim: claim type (`consultant_share`, `production_cost`, `material_consumption`, `vendor_charge`, `referral_fee`, `other`), earning party (Part J identity), basis, **frozen rate + snapshotted party name/rate**, source record, accrual state.
- `contribution_postings` — accrual events, computed on the **delta of cleared cash since the last posting**, never on amount billed. Reversal = negative counter-entry; no updates, no deletes.
- `credit_lots` / `credit_applications` — FIFO wallet with expiry and an anti-cycle guard.
- `org_claim_types` — which claim types an organisation may use, so a lab tenant gets production/material and a clinic gets consultant share, from one engine and no fork.
- Pure-TS mirror of every rule in `src/lib/contribution-rules.ts` with vitest tests; the SQL and the TS must agree on the same fixtures.
- Screens: consultant statement (period, procedure, rate applied, accrued, paid, pending, CSV export), job cost & margin, and a shadow-vs-manual reconciliation view.

**Medium (touches workflows):** invoice/estimate transition table + a single choke point that every one of the call sites in §1 routes through; credit-note corrections; making issued/paid invoices non-editable; optional verification step.

**High (touches financial records):** nothing. The 95 existing invoices are **never re-priced** — rate resolution is keyed on the line's own date, claims reference invoices read-only, and I will add a guard test asserting the pre-existing 95 totals are byte-identical before and after each step.

## 4. Sequencing

A8 is already done, so the percentage-based work is unblocked. Order: identity backfill finished (3 queue items + populate `entity_affiliations`) → rate cards → claims/postings in **shadow mode for one full billing period**, numbers exported for you to compare against manual calculation → transition table + immutability → credit wallet → payouts go live only after a period reconciles.

Part I4 recommendations: **yes** to MIME/size allow-list (already partly in `upload-limits.ts`), HMAC on public webhooks, mandatory reason dialogs on destructive actions, purge restricted to one super-admin by DB trigger. **Later** for impersonation and MFA step-up (real value, but they touch the auth path and want their own turn). **No** to replacing signup requests with invite-only until you say so — your signup-request flow is live and approved-by-admin already.

Each step ships alone, with what to click and what failure looks like, per your rule 2.

## 5. Questions I need answered before writing any of it

1. **Share model per consultant: flat percentage, per-service percentage, or tiered by volume?**
  **Accrual grain: per procedure, or per invoice?**
  **Payout cycle and who approves a payout run — and separately, who may approve a rate change?**
  **TDS / GST on consultant payouts: is the accrued figure gross with TDS deducted at payout, and is the consultant's share of GST their liability or the clinic's?**
  **Production costs: deducted from that case's income, from total income, or reported separately?**
  **Material consumption: always attributed to a job, or sometimes to overhead?**
  **Credit expiry period, and can a clinic's advance be refunded to cash or credit only?**
  **Overpayment: keep as credit (my proposal) or hard-clamp receipts to outstanding?**