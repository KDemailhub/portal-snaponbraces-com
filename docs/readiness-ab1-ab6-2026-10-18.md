# Use-readiness advice — AB1–AB6, 18 October 2026

## Verdict
Not ready for unrestricted clinic production use. Passing administrator page reads and unit tests does not close money/access defects or clinical transaction proof. Sprints are delivery batches, not certificates. User-deferred country-law/DPDP and email work is excluded from this technical review, not certified.

No production rows, financial rules, access policies or schema were changed in this review. Only the approved read-only test-candidate panel, tests and documentation were added.

## AB1 — CONFIRMED DEFECT

Issuer inheritance is the correct third option, but must be paired with enforcement for non-draft INSERTs. Populating Shop fields alone leaves future/direct database writers able to bypass the UPDATE-only guard.

Evidence: src/lib/shop-order.server.ts:91–115 and src/lib/shop-link.server.ts:241–268 insert sent estimates with merchant_details={}; src/lib/estimate-decide.server.ts:98–120 inserts a sent standard invoice carrying the estimate's merchant_details but only legacy place_of_supply, not the structured fields/issuer explicitly. Live trigger is BEFORE UPDATE OF status, not INSERT.

Proposed sequence:
1. Resolve explicit **seller/issuer organisation** for Shop. The buyer's pricing/stockroom org is not evidence of the seller; never infer this from membership or fabricate legal values.
2. Resolve authorised issuer for every writer; freeze merchant_details name/address/tax/footer snapshot from organisation parameters. Carry issuer and structured supply fields through estimate conversion and credit notes.
3. Draft saves remain possible with incomplete parameters. Missing seller/legal/supply data prevents issue, with clear refusal or a deliberately supported pending-order workflow—not a fabricated sent document.
4. Add a common database validation predicate for draft→sent/approved and non-draft insertion, after callers have migrated. Exact trigger ordering must resolve issuer before validation; test returned snapshots, number assignment and refusals.
5. Prove Shop, shared Shop, approval, clinical billing and conversion flows; test a deliberately invalid direct insertion fails.

Other active writer families found: Billing through services/billing.ts; WorkOrderDetail; GlobalKanban; apply-clinical-proposal; direct case-conversion.ts:428; services/estimates.ts create/duplicate; estimate-decide.server.ts; live bill_procedures; estimate_from_plan_option; production completion trigger auto_create_invoice_on_job_completion; issue_credit_note. Test seed/harness inserts are not production workflow evidence.

Options: **A recommended:** inheritance plus universal issue validation; preserves draft workflow and historical documents, refuses incomplete issuance. **B:** create order/estimate drafts pending seller completion; requires Shop/My Orders/notification lifecycle changes, delays ordering and approval. Neither option is a legal compliance certification. Draft estimates are not automatically subject to identical tax-invoice law; the current application rule intentionally validates them too. Existing incomplete issued documents require separately approved disposition; no retroactive fabricated snapshots.

Blast radius: all document writers, Shop approval and automated billing. Migration/backfill: additive configuration/validation only after exact seller decision; no automatic existing-row edits. Rollback: revert callers and new trigger in a coordinated release; do not reopen a bypass silently. Effort: medium cross-path change, not a one-line Shop patch.

## AB2 — CONFIRMED DEFECT; choose separate function

Live can_access_patient(_user_id uuid,_patient_id uuid) has no archive condition. Current live text-based caller enumeration: **106 directly dependent policies, 123 transitively dependent policies; 32 direct function callers, 44 transitive callers**. The previous 73-policy scope is obsolete. These are dependency matches, not 123 demonstrated leaks; outer predicates may already restrict some branches.

Recommended interface: retain can_access_patient(user,project) for active clinical access, and add can_read_project_financial_history(user,project). Share one underlying identity predicate so owner/typed-assignment/Circle/expiry logic cannot diverge. The financial function permits archived history only with the intended financial-read permission and scope, never merely because a project exists.

Exactly three current financial SELECT policies directly call can_access_patient: Users can read accessible invoices, Users can read accessible expenses, Users can read accessible receipts. Edit those SELECT predicates to use the financial reader. Invoice UPDATE remains active-project-only. Receipt INSERT's nested invoice SELECT will now see financial history: its own can_access_patient guard must remain explicit so that read exemption does not become a write exemption. Other receipt write policies still require the separately planned tenant-scope repair.

Alternative optional _include_archived boolean parameter requires removing/replacing the existing two-argument signature or carefully avoiding ambiguous overloads; otherwise existing callers keep using the old function. Its availability in arbitrary writes is easier to misuse. It still needs the three financial SELECT edits and the full dependency regression walk; it does not shrink the archive blast radius.

Separate function adds one reader and three immediate SELECT-policy edits; changing active semantics affects all dependent branches. Keep as a focused, independently verified Step C sub-step, not bundled with receipts/jobs/audit fixes. Use before/after parity with deliberately expected archived clinical reductions and unchanged authorised finance reads. Prove active access, archived denial, historical read, cross-clinic denial and denied archived write as actual non-admin actors. No project backfill required. Rollback restores previous predicates, which restores the known archive risk; never present that rollback as safe production operation. Effort: medium-to-large verification surface.

**Restore — separate CONFIRMED DEFECT:** restrictive patients SELECT requires archived_at IS NULL unless admin. Dashboard.tsx:273–278 uses direct UPDATE archived_at=null and cannot target hidden archived rows for a non-admin. Dedicated authorised audited restore must resolve this without regranting general archived clinical access. Existing behavior is already broken; archive hardening did not cause it. Current evidence is source + live policy, not a fresh non-admin reproduction.

## AB3 — PARTIALLY INTENTIONAL

Live guard validates legal name, address, structured supply country and nonempty items only on OLD draft → NEW sent/approved. No type filter. Actual UPDATE refusal is still unproved by controlled writes.

- Exactly four current non-deleted drafts: INV-2026-0001, 0002, 0034, 0035; each has country/items and lacks name/address. Current snapshots, not merely organisation profiles, must satisfy the rule.
- Four already-sent bills INV-2026-0011, 0015, 0016, 0017 also lack name/address. New guard leaves them unchanged; historical legal defect is not closed.
- Estimate draft sending is covered; sent→approved is not. Draft approval with invalid fields is covered.
- Conversion-created draft, automatic production draft and clinical procedure draft are allowed at creation, blocked at send if incomplete. Structured-country omissions in these writers are an additional missing-field refusal.
- issue_credit_note inserts issued, copying the original snapshot; this guard does not validate it. Legacy originals can propagate incomplete details. Step 6 remains open.
- Direct sent insertion and other status transitions are not covered by this particular trigger. Other transition/FX triggers remain independent; no claim that every alternative is allowed.

Thus the four blocked drafts are the current-row effect, not the full flow effect or a complete legal repair.

## AB4 — CANNOT REPRODUCE the claimed wrong ID

The user's quoted phase ID was correct. My prior correction was wrong. Live joined read:

- Project: d4036ccf-29f9-401a-9649-a7c52ea5498f; archived_at 2026-10-17 07:06:12.827+00.
- Phase: 1f19f479-598b-435a-8238-d54f89a165c9; is_deleted=false.
- Plan: 727e17bf-0f09-455d-9ff2-27d170a4de6b; published; is_deleted=false.

## AB5 — prior limitation statement was wrong

Read-query tooling is SELECT-only and shell database access is restricted. That does not mean this workspace cannot edit rows: the managed data-write tool is available for approved data corrections; migrations handle schema plus schema-associated backfills only. User need not do corrections in an SQL editor. No production mutation without explicit approval, posted exact scope, before/after readback and rollback/retention review. INV-2026-0034 correction and revision backfill remain separately authorised work; this advice request does not authorise them.

## AB6 — implemented and verified

docs/test-data-teardown.md saved. /admin/health → Check test records lists bounded candidate IDs/states, including archived/soft-deleted rows. Server checks caller's explicit admin role, fails closed and reads through caller RLS; no privileged client or writes. Query errors are unknown, caps visibly partial. Markers are not deletion authorisation.

Signed-in admin browser result: **10 candidates**, including exact phase and published plan above, no page errors. Three active marked entities also remain and need provenance review. Eight focused tests passed: admin denial/NULL/error, explicit role check, scoped empty result, retained-child discovery, data-query failure and truncation. Latest preview build: OK. No fixtures created/deleted by verification. This is not a full storage/orphan/login scan.

## Next sequence toward technically use-ready

1. Finish actual non-admin Step A save/readback and hostile-input proof; never substitute admin tests.
2. Close issuer inheritance + direct-issue guard as one focused money change, after seller identity is specified; no backfill silently.
3. Separately repair receipts, production_jobs and audit_logs tenancy; then archive/history predicate with explicit Restore decision and dependency proofs. Do not defer populated broad-role tables on a false zero-row premise.
4. R1: lineage → refinement/approval functions → every authoring caller → lock triggers last → separately approved revision-1 backfill. Exclude retained test plan.
5. Full shared-link/media/action stop-access sweep, private image fix, storage controls; 12-hour offline TTL is freshness policy, not immediate revocation while disconnected. Prove sign-out/reconnection cleanup.
6. Real clinic/doctor/lab transaction walks across billing, appointments, production, dispatch, stock and notifications, including cross-clinic negatives and saved readback. Add uptime/error/auth-denial alerts, verify automation and database-plus-storage recovery drill; AAL2 remains approval-dependent.

Only then recommend a controlled single-clinic rollout of verified workflows; unrestricted use still waits on remaining required evidence. User-supplied legal identities, seller parameter, MFA setup and email configuration remain explicit dependencies; no invented values or certification.