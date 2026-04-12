
Complete hardening plan for the clinical, billing, archive, and role-testing flow

What I found
- Consent generation is currently split across multiple implementations. The main flow likely breaks because it:
  - uses relation-style selects on `patient_consents` even though that table has no declared relation metadata in the client types,
  - writes `"__none__"` into `treatment_option_id` instead of `null`,
  - and does not surface insert/select errors clearly.
- Procedure invoicing is only a prefill shortcut today. Executed procedures open Billing with text, but Billing never receives procedure IDs and never writes `invoice_id` / `billing_status` back to `procedure_records`.
- Test users likely are not visible because `create-user` creates auth users/roles/assignments but does not create/upsert `profiles`. Team Management lists `profiles`, and there is a `handle_new_user` function but no trigger installed.
- Impersonation is only partially applied in scope helpers, so “view as user” will not always reflect exact access behavior.
- The chart is still mostly display-only in the workflow panel; findings and execution use separate tooth-selection flows.
- Archives currently cover only a subset of records, so clinical and operational restore/delete behavior is incomplete.

Assumption for this pass
- I will use the existing `user` role as the viewer-equivalent role, and keep `patient` as the patient portal role, instead of introducing a new RBAC role branch right now.

Implementation plan

1. Fix user bootstrap + impersonation testing
- Update the user-creation backend to always upsert `public.profiles` immediately after creating a user.
- Backfill missing profiles for already-created users.
- Seed and verify a usable test matrix: doctor, coordinator, receptionist, accounts, production, designer, patient, and viewer-equivalent user.
- Fix impersonation helpers to consistently use the effective impersonated user across role checks, scope checks, and access filtering.

2. Unify and repair consent generation end-to-end
- Consolidate consent generation to one shared flow/component and remove duplicate drifted logic.
- Replace relation-dependent `patient_consents` nested selects with safe separate lookups.
- Normalize “no linked plan” to `null`.
- Add proper loading/error toasts so failures are visible.
- Generate from finalized plan/selected steps with correct placeholders for patient, doctor, date, age, teeth, procedures, and treatment plan name.
- Keep draft, edit, sign, print, and linked-plan display in the same flow.

3. Properly link invoices to executed procedures
- Pass actual completed unbilled `procedure_records` IDs into Billing, not just prefilled text.
- On invoice save, mark only those selected procedures as billed and write `invoice_id`.
- On invoice delete/reopen/void, reconcile linked procedures safely.
- Show linked procedure ledger inside the invoice and linked invoice badge inside procedure history.
- Align permissions so the roles that see “Generate Invoice” can actually complete invoice creation.

4. Refactor the clinical module around one interactive chart
- Make the chart the single tooth-selection surface with shared `selectedTeeth` + `activeTool` state.
- Clicking Findings / Plans / Execution activates that tool; chart selection feeds the active panel directly.
- Desktop: chart + findings on top, plans + execution below.
- Mobile: compact sticky chart pinned at the top, collapsible sections below.
- Tooth hover/click should show a combined per-tooth ledger: findings, plan steps, procedures, status, notes, newest first.
- Keep permanent + deciduous support, arch/range selection, and Palmer-friendly visibility.

5. Tighten findings → plan → execution behavior
- Each saved finding remains one ledger row.
- Plan builder supports per-tooth steps and grouped steps (arch/range/custom selection).
- Finalizing a plan creates linked procedure records and records who finalized it.
- Execution supports partial completion: pending steps stay active, completed steps move to descending history, chart colors update immediately.
- Keep notes/history in descending order across findings, procedures, and related clinical notes.

6. Expand archives into a real restore system
- Add missing soft-delete/archive coverage for clinical and operational tables that currently cannot be archived consistently.
- Extend Admin Archives to include treatment plan options, procedures, findings, consents, appointments, clinical notes, communications, and other relevant module records.
- Centralize restore/permanent-delete helpers so parent restore can recover linked child records with relational context intact.
- Ensure permanent delete only happens from Archives and logs the action.

7. Improve audit logs + relational navigation across modules
- Log plan finalization, consent generation/edit/sign, procedure start/complete, invoice linkage/unlinkage, archive restore/delete, and seeded user creation.
- Add/repair relational badges and preview links across patient, plan option, procedure, invoice, appointment, production job, shipment, CRM, and archives.
- Make cross-module navigation context-aware instead of loose text jumps.

8. Security hardening during the pass
- Review RLS for any archive-expanded tables and any team/user-management reads used by admin screens.
- Keep admin-only operations in backend functions.
- Prefer secure public profile reads where possible; only fetch sensitive fields like password hints in admin-only flows.
- Verify the final flow works without weakening current access intent.

Main files/areas to touch
- Clinical: `ClinicalWorkflowPanel.tsx`, `ClinicalFindingsPanel.tsx`, `TreatmentPlanOptionsPanel.tsx`, `ProcedureExecutionInline.tsx`, `ConsentFormEditor.tsx`, `PatientDetail.tsx`
- Billing: `Billing.tsx`
- Admin/testing: `TeamManagement.tsx`, `CreateUserDialog.tsx`, `supabase/functions/create-user/index.ts`, impersonation/scope hooks
- Archives/audit/navigation: `AdminArchives.tsx`, `lib/audit.ts`, shared delete/restore helpers
- Database work: profile backfill, test-user seeding, and any archive-field migrations needed for missing soft-delete coverage

Execution order
1. Fix profile bootstrap + impersonation consistency
2. Seed/verify test users
3. Repair consent workflow
4. Implement invoice ↔ procedure linkage
5. Refactor shared interactive chart workflow
6. Expand archive coverage + restore logic
7. Add missing audit/navigation integrations
8. Run full QA across admin, doctor, receptionist, accounts, production, designer, patient, and viewer-equivalent perspectives
