# Step C — receipts & production_jobs tenancy scoping (18 Oct 2026)

Migration: `drizzle/migrations/0042_step_c_receipts_jobs_scoping.sql` (applied).

## Before state (live pg_policies, 18 Oct 10:32 UTC)
- `receipts` UPDATE/DELETE "Accounts can …": bare `has_role(auth.uid(),'accounts')` — any accounts user could modify/delete any clinic's receipts. SELECT was already invoice-scoped.
- `production_jobs` SELECT "Staff can read jobs": `doctor`/`clinical`/`lab` roles read EVERY job across all tenants (no `can_access_patient`).
- `audit_logs`: already scoped — admin-only full read plus per-role domain-target SELECT ("Staff can read domain audit logs"). No change needed; earlier "broad staff read" finding is superseded.

## After state
- Receipts accounts UPDATE/DELETE now require the same invoice-access predicate as SELECT (owner/primary/secondary/accessible patient). Admin policies unchanged.
- production_jobs SELECT: internal roles (admin, production, dispatch, coordinator, designer) and named assignees keep board-wide read; doctor/clinical/lab/customer_agent now require `patient_id IS NULL OR can_access_patient(auth.uid(), patient_id)`.

## Parity
- `access_parity_take` is not executable via the managed query tool (42501); policy text diff above is the parity record. Non-admin role walk remains blocked on the user-provided non-admin account (Step A).

## Related code change (same turn)
- Case conversion now bills from the supplying lab's typed organisation: `src/lib/lab-seller.ts` freezes legal name/address/tax ID/prefix, blocks conversion of billable requests when the lab has no linked organisation or incomplete billing profile, writes `issuer_org_id`, and uses sequence-backed `next_document_number` under the seller prefix (replaces hand-rolled `INV-YYYY-####` scan).
