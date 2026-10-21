# Pending readiness follow-up

## Verdict
Not fully use-ready. Delivery is repaired for callers whose existing RLS permits every linked job update; remaining money and signature defects require separate isolated turns. No historical invoices, prices, permissions or memberships were rewritten.

## Delivery proof
- `deliver_shipment` runs with invoker RLS, locks shipment and jobs in stable order, refuses missing/deleted/stale/NULL-stage jobs, updates all jobs and shipment together, and supports already-delivered retry repair.
- `emit_shipment_lifecycle` emits one event for each distinct linked project, not an arbitrary first project. Browser shipment creation no longer duplicates DB lifecycle events.
- Live `shipment_delivery_selftest(false)` reproduces the former writer failure: `passed=false`, `failures=[both jobs must be delivered]`. `shipment_delivery_selftest(true)` passes, including two project events, retry without duplicate events, stale refusal with rollback, and unchanged invoice count. All test inserts roll back.
- Administrator clicked Confirm linked delivery on retained test shipment d247a4ca-45f7-4afe-90b2-1280f93bc056. Refreshed job 119b60db-5487-4a93-afd7-175ea9fca16b reads current_stage=delivered, status=completed; project Workbench shows Delivered.
- Full paginated access probe, before and after: 3,410 cells, 1,119 grants, exact row equality. SHA256 `0a71bb6ab271f0099c2d4cb8b15e09a1a280b2bfdcbfc565e60aba1b7281a346`.
- 243 tests pass in 35 files; latest observed build OK. Two service tests fail before the fix and pass after.
- Existing dispatch-role production_jobs UPDATE policy does not grant dispatch. This repair deliberately does not bypass it. Dispatch-role end-to-end write remains blocked pending its own approved access correction and role walk.
- All-jobs-delivered plan-completion reaction is asynchronous and remains unverified. No approved-plan content changed.

## Payment diagnosis, unchanged
Live invoice 7fc04d40-6b11-4985-a66b-7dd3ca8407cb still has amount_usd=30, balance_due=30, status=draft despite the retained $5 receipt. Detail computes $25 separately.

`src/services/billing.ts:recordReceipt` inserts receipt then separately updates invoice. Live `invoices_enforce_transitions` allows draft→sent/cancelled/retired, not draft→partially_paid. A failed second request cannot roll back the receipt. Detail and proposal callers compute different draft-payment states. Needed: one authorised transaction, server-derived balance, concurrency/idempotency proof, an explicit draft-payment contract preserving legal issuance guards, and reviewed exact-ID historical reconciliation. Do not silently enable draft→paid or bulk backfill.

## Consent diagnosis, unchanged
Live signed_consents has zero table grants; INSERT and SELECT policies both use can_access_patient. No unrestricted/admin bypass was added. `ConsentSignDialog` exists but has no component caller; the visible ConsentFormEditor Sign only sets patient_consents.status/signed_at, not a signature record. Required: wire the real signing flow, bind successful persistence to its draft, keep guardian and verification controls, and prove write/read as the authorised clinical role. Do not equate status-only marking with e-signature.

Administrator reopened latest saved test consent 7f798513-113d-4b49-99c2-0d69d8a413b3 from Clinical → Plans and printed it. The print window shows ZZ Test Clinic, matching saved wording; live readback confirms printed_at and printed_by with correct_clinic=true. Earlier draft b9b42f5a-3e92-447f-91dd-d59d7699d701 remains unprinted. Structured answers remain blank; physical printing, full-field round-trip and OTP delivery remain unverified.

## Other open gates
All-role transactions, shared media/action revocation, offline reconnect recovery, backup/restore drills, monitoring and notification outcomes remain evidence-gated. Catalogue service assignment/exclusion approval, retention policy and legal details require user decisions. Sender/email and bucket MIME configuration remain user-dependent; no certification of those settings. roadmap.md retains the detailed historical list; this report supersedes stale delivery-failure entries, not unrelated outstanding gates.