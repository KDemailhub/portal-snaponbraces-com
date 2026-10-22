# Pending readiness follow-up

## Verdict
Not fully use-ready. New receipt posting, delivery and witnessed signature persistence are repaired. Historical receipt reconciliation, signed-print role visibility, dispatch-role access and operational proofs remain open. Historical invoices remain untouched.

## Delivery proof
- `deliver_shipment` runs with invoker RLS, locks shipment and jobs in stable order, refuses missing/deleted/stale/NULL-stage jobs, updates all jobs and shipment together, and supports already-delivered retry repair.
- `emit_shipment_lifecycle` emits one event for each distinct linked project, not an arbitrary first project. Browser shipment creation no longer duplicates DB lifecycle events.
- Live `shipment_delivery_selftest(false)` reproduces the former writer failure: `passed=false`, `failures=[both jobs must be delivered]`. `shipment_delivery_selftest(true)` passes, including two project events, retry without duplicate events, stale refusal with rollback, and unchanged invoice count. All test inserts roll back.
- Administrator clicked Confirm linked delivery on retained test shipment d247a4ca-45f7-4afe-90b2-1280f93bc056. Refreshed job 119b60db-5487-4a93-afd7-175ea9fca16b reads current_stage=delivered, status=completed; project Workbench shows Delivered.
- Full paginated access probe, before and after: 3,410 cells, 1,119 grants, exact row equality. SHA256 `0a71bb6ab271f0099c2d4cb8b15e09a1a280b2bfdcbfc565e60aba1b7281a346`.
- 243 tests pass in 35 files; latest observed build OK. Two service tests fail before the fix and pass after.
- Existing dispatch-role production_jobs UPDATE policy does not grant dispatch. This repair deliberately does not bypass it. Dispatch-role end-to-end write remains blocked pending its own approved access correction and role walk.
- All-jobs-delivered plan-completion reaction is asynchronous and remains unverified. No approved-plan content changed.

## Payment repair and remaining historical reconciliation
Live invoice 7fc04d40-6b11-4985-a66b-7dd3ca8407cb still has amount_usd=30, balance_due=30, status=draft despite the retained $5 receipt. Detail computes $25 separately.

`src/services/billing.ts:recordReceipt` now calls invoker-RLS `record_invoice_receipt` (0060). It locks the invoice, inserts the receipt and recomputes receipt/credit-derived balance in one transaction; FX inherits the invoice snapshot. Drafts stay draft, including full prepayment, preserving legal issuance guards. UI and clinical proposal callers consume the authoritative result rather than choosing invoice payment state. No receipt/invoice table policies changed.

- Legacy `receipt_posting_selftest(false)` fails the $30 draft/$5 receipt balance check; atomic `receipt_posting_selftest(true)` passes. Fixtures roll back. Covers retries, mismatched retries, invalid zero amount, draft prepayment, negative overpayment, KES FX, issued settlement, credits and forced rollback.
- Administrator saved $5 through Record Payment on isolated SB-2026-0003 (`1b57d6db-eb9b-4424-a3f9-175218c01ecb`); reload showed $25 balance and the receipt.
- Two simultaneous RPC payments ($2/$3) both persisted. Two simultaneous retries of the $2 key returned `replayed=true` and the same receipt ID. Readback returned exactly three receipts ($5/$2/$3), draft, balance $20; refreshed UI and screenshot matched.
- 245 tests across 36 files pass; latest observed application build OK. Non-admin money writer role walk remains unverified. Historical exact-ID balance reconciliation remains separate; no bulk backfill or silent draft issuance.

## Consent signing verification — 22 October
The earlier zero-grants diagnosis was incorrect. Atomic finalization now authenticates the caller and binds email challenges to caller/project/content/signer, or requires a named witness. Guardian enforcement remains database-backed. Direct signature writes are revoked; signed draft status requires persisted signature.

- Test doctor saved signature `876c6aba-13bf-4d32-a08d-c36005020ea5` linked to draft `2301133b-b969-4755-8d7d-e2ec2af970eb`; doctor readback and live SQL confirmed persistence and signed status.
- Public verification correctly reads “Witnessed signature — no email verification”. Missing witness, invalid OTP, status-only signing and signed content modification all rejected in authenticated browser calls; untouched test draft remained draft.
- Project parity: 210 cells/33 grants, fingerprint `d7d8f13a3d218ee1a836b02587fd1ddb`; permission parity: 3,045 cells/1,086 grants, fingerprint `2f0dcb76ecf9553ca59c3689300bc13b`, unchanged from baseline. These do not measure table DML grants, which deliberately changed.
- Signed-print metadata exception added without permitting wording edits. Printing now includes stored signature when readable and fails closed otherwise. Follow-up administrator browser lookup returned no signature row despite privileged SQL confirming one; role visibility/print proof remains open, not certified.
- 250 tests pass across 38 files. Email delivery and full guardian/witness identity validation remain unverified. Three Project monitoring findings remain pending for separate investigations.

Administrator reopened latest saved test consent 7f798513-113d-4b49-99c2-0d69d8a413b3 from Clinical → Plans and printed it. The print window shows ZZ Test Clinic, matching saved wording; live readback confirms printed_at and printed_by with correct_clinic=true. Earlier draft b9b42f5a-3e92-447f-91dd-d59d7699d701 remains unprinted. Structured answers remain blank; physical printing, full-field round-trip and OTP delivery remain unverified.

## Other open gates
All-role transactions, shared media/action revocation, offline reconnect recovery, backup/restore drills, monitoring and notification outcomes remain evidence-gated. Catalogue service assignment/exclusion approval, retention policy and legal details require user decisions. Sender/email and bucket MIME configuration remain user-dependent; no certification of those settings. roadmap.md retains the detailed historical list; this report supersedes stale delivery-failure entries, not unrelated outstanding gates.