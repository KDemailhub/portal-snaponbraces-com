# Workflow verification — 19 October 2026

## Verdict

Do not certify full use-readiness. The real-project lab links were approved and applied, and the retained test workflows exposed financial and consent blockers. No additional money/access rule changes were made in this turn.

## Approved real-project links

Six active real projects previously had NULL lab_id. Each now references Snapon Braces lab `9e2ea2c5-5d9a-479e-9f57-66de6019e016`, linked to the sole internal organisation `41b8ea9c-22b5-4a26-a117-715f79726caa`.

Project IDs: `085189be-cd1c-488a-969f-966f565306e0`, `b8484258-5678-4277-b534-e0a78c910ed8`, `abc5db2d-e413-4eb3-9b88-9347aa4d8220`, `330a8fc9-07fb-4779-99a2-65394e045c44`, `1c10a414-d4a0-47c1-afb7-03cd2282fae3`, `61282004-f4fd-463f-bcfd-cd9751bbac11`.

Authenticated update required NULL lab and active parent and returned exactly six rows. A before/after access_parity_probe comparison returned 1,000 cells and six expected project grants to the existing lab-assigned test designer, no losses in those cells. **This probe response was capped: it is not full permission-matrix parity proof.** No permissions, roles or memberships were changed. Signed in as that designer, Linda's real project and published report opened, and all six newly linked projects plus the existing workflow fixture read back. Other internal users still need their own explicit assignments; being staff alone does not grant project access.

## Retained workflow evidence

- Test project: `c12379ce-79d4-4c89-bf01-8bf99d411a43`.
- Job: `119b60db-5487-4a93-afd7-175ea9fca16b`. Browser moved through Scan, Design, Approval, Print, Form, Trim, QC, Pack and Ready. Reload showed changes and history; live SQL counted 15 stage rows including pre-existing seed rows.
- Shipment: `d247a4ca-45f7-4afe-90b2-1280f93bc056`, tracking `ZZ-20261019-TEST`. Created and marked delivered through Dispatch; delivered state survived refresh. No physical shipment was sent.
- Appointment: `ece19db6-8238-46cb-993c-354ecf225a49`, 22/10/2026 11:30, ZZ Dr Test, room `ZZ readiness test`. Browser creation and refreshed patient appointment list passed; live SQL confirmed date/provider/room.
- Test payment: $5 cash receipt `8fd82408-5e21-49cc-be14-a26fb152f386` on `SB-2026-0002` (`7fc04d40-6b11-4985-a66b-7dd3ca8407cb`). Receipt saved, refreshed detail showed $25 outstanding. Live SQL still reported invoice balance_due=30, status=draft: read surfaces do not share reconciled persisted state. Payment totals/list/report parity remains failed, not certified.
- Consent generation saved draft rows `497af566-add9-4738-8477-0c3e2a467cbe` and `9c69fccc-a36d-4975-b983-f1e179191eb0`. Patient/date placeholders resolved; structured blanks were not completed. Print, reopened draft and full field round-trip remain unverified. Witnessed signing did not produce a signed row. No OTP/email delivery was tested.

## Blockers discovered

1. **Dispatch automatic bill uses the buyer as seller and duplicates the case charge.** Live trigger `trg_auto_invoice_on_job_complete` calls `auto_create_invoice_on_job_completion()`. It checks only production_job_id for an existing bill, then inserts copied case_request_items without issuer_org_id or a legal seller snapshot. Existing conversion bill SB-2026-0002 has supplying-lab issuer and case_request_id but NULL production_job_id, so dispatch creates another $30 bill: `3d5f45dd-7f5d-42a2-961d-9960e1316242`, ZZC-2026-0001, issuer=buying test clinic. This is a verified live trigger defect, not an assumed wrong lab assignment. Needs explicit seller resolution and case/job charge idempotency, with a rolled-back trigger test and real flow proof. Do not issue the accidental test draft.
2. **Delivery does not complete the linked job lifecycle.** Shipment is delivered, job remains dispatched/completed, shipment.patient_id=NULL. ShipmentsPanel create payload omits patient linkage; markDelivered updates only shipment. Patient-linked events and delivered-job reactions cannot be certified. Multi-project shipments require resolving every job's project, not choosing one patient arbitrarily.
3. **Receipt/balance disagreement.** Persisted receipt exists but persisted invoice status/balance did not follow it. Detail recalculates $25 while stored balance remains $30. Inspect every receipt writer, reports and state-transition guards before changing money rules.
4. **Consent signature persistence blocked.** Live signed_consents grants query returned no grants; policies require can_access_patient without an explicit admin alternative. Administrator signing produced zero signed rows. Inspect both Data API grants and actual authenticated policy outcome before a narrowly scoped repair; do not bypass OTP or consent controls.
5. **Consent clinic placeholders use global branding.** Generated form for ZZ Test Clinic said Clinic: Snap-on Braces. `src/lib/consent-placeholders.ts` resolves clinic_name/address/phone from global branding, not the project's typed clinic record. Treat this as incorrect clinical-document identity.

## Checks and limitations

237 tests passed in 33 files. Latest observed preview build log: build OK. These do not negate the live workflow failures. Only the already approved lab-link data change was applied; financial/security fixes need their own turns under the one-change discipline. Test bills, receipt, shipment, appointment and consent drafts were retained for inspection, not silently deleted.

Remaining broad readiness gates in roadmap include shared-link/media revocation, offline recovery, backup/restore, complete notification and role transaction proofs, and email delivery configuration. Legal details were deferred by the user; email setup belongs in this workspace per latest instruction.