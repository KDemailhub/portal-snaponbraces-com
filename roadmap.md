# Roadmap — clean rebuild for production readiness

## Current request — draft plans admin-only (1 Jan 2027)
- [x] Draft treatment plans are readable by administrators only, now enforced in the database (0076) as well as on the project screen; published, approved, completed, on-hold and rejected plans keep their existing visibility.
- [x] Verified with simulated reads: a clinic user sees 125 plans and 0 drafts; the administrator sees 143 plans and 1 draft. Access parity checksums byte-identical before/after. 358 tests pass.
- [ ] Revisit if a non-admin is ever given plan-authoring rights: new plans start as draft and the table has no author column, so an author-owned draft rule would be needed. Not needed today — the only design.edit holder is the administrator.

## Current request — clearer phase and plan navigation
- [x] Slim bordered top plan tabs, compact phase actions and distinct static statuses; desktop/tablet/phone adjustments. Project Details only; wider rollout intentionally deferred.
- [x] Latest creation-time phase/visible plan opening; explicit phase/plan links and URL selection preserved. Six regression tests pass.
- [x] Temporary-user/browser-only fixture checks pass on desktop, tablet and phone: latest-first, keyboard tabs, reload/Back, hash links, menu and rename reachability, no overflow. No real clinical records changed; saving/actions not exercised. 358 tests pass, application checks OK. Email configuration unchanged.

## Current request — manual IPR and multiple tooth markings
- [x] Full-tooth blank grid, common or separate-surface entry, and independent multiple markings with legacy compatibility. CSV parser unchanged.
- [x] Desktop/390px browser checks passed with a temporary account and browser-only responses: common/separate values, independent multi-marking, full arches, no phone overflow. No real plan saved; real save/reopen remains unverified.
- [x] CSV regression coverage added; independent review clean, application checks OK. Full regression suite checked before final commit.

## Current request — notification search and dates
- [x] Live search queries saved notification titles/body, retains search/tab in URL and keeps existing access filtering; safe literal-search tests pass.
- [x] List and bell show DD/MM/YYYY HH:mm. Desktop/390px browser check passed using a temporary account and stubbed notification responses; no real notifications or emails created.
- [x] Live new_remark enables email/in-app/admin/actor/related parties; 34 accepted sends recorded, with older 12 failed/9 dlq records. Domain active; inbox delivery and a fresh real remark were not tested. Public-link guest remarks only save (no trigger or sender); reported as a gap, not changed in this UI request.
- [x] 344 tests pass, latest build OK; independent review reports no defects.

## Current request — restrict direct backup execution (17 Dec 2026)
- [x] Revoked direct client calls on only the two backup functions, retaining the privileged server path (0075).
- [x] Four client calls denied; server empty-manifest and restore dry-run probes passed; function bodies and unrelated function access/policies unchanged. Project/invoice count and content hashes unchanged.
- [x] 341 regression tests pass, latest build OK; basic security recheck no longer reports the two findings; management tool confirms both already resolved.
- [ ] Separate existing defect: patient-data backup manifest has too few format arguments. Unchanged by this permission fix; correction awaits separate approval. Signed-in full export/restore drill not performed (no matching account for the requester); no real records restored for testing.

## Current request — notification email safeguards (15 Dec 2026)
- [x] Shared send tracking and guarded manual retry/dismiss on existing logs; no background email queue.
- [x] Admin warning and recovery tab within Email & Alert Templates; sender-only message status.
- [x] Admin desktop/390px list, paging/reload and fixture single/bulk dismiss verified. Safe retry/concurrency and sender counts tested without sending real emails. Sender-status visual walk and live resend remain unverified; tests/build checks recorded below.

## Current request — historical client invoices and direct issue action (13 Dec 2026)
- [x] Imported 39 missing non-void bills and 39 receipts silently; 5 Empire bills already existed; inv_2024105 settled as confirmed.
- [x] 8 proven duplicates cancelled into inv_2024142/inv_2024143 with history; list in Files. Philip/Livy kept issued; $10 PayPal left out.
- [x] 3 generator drafts corrected to USD with old values retained.
- [ ] Linda Isaka's generator item: waits on which of two drafts (INV-2026-0030 / INV-2026-0002) matches. (done: INV-2026-0002 confirmed)
- [x] Issue Invoice in draft three-dot menus; temporary draft issued once with one event and audit entry; tests pass.

## Current request — issue draft invoices (16 Nov 2026)
- [x] Removed the obsolete mandatory tax-location country check; retained issuer name/address and invoice-item validation with safe, clear errors (0074).
- [x] Live regression probe (0073) performs actual INSERT/UPDATE statements against an isolated temporary invoice-shaped table running the production trigger: eight checks failed before, all nine passed after, fixtures rolled back. Fourteen related application tests pass; build OK. Existing invoices unchanged; signed-in Issue Invoice button not rechecked in this pass.

## Current request — sender email setup (15 Nov 2026)
- [x] Checked info.portal.snaponbraces.com: setup already exists and is verifying DNS; no duplicate provisioning or third-party change made. Live sending waits on DNS verification (external dependency, up to 72 hours).

## Current flow sweep — one reliable file rule everywhere (15 Nov 2026)
- [x] Inventoried file selection, preview, download, shared view, background signers and storage references across plans, messages, public replies, cases, patient portals, clinical visits, aligner tracking, Quick Capture, tools, Shop requests, knowledge sources and the media library.
- [x] Applied the rule: chosen files preview before save; saved authorized files resolve fresh, including token-checked public shares. Added staged previews/uploads, renewing signed links, stable storage paths and fail-closed legacy handling.
- [x] Fixed confirmed violations without changing settled records or unrelated data. Scoped public replies by root conversation instead of subject (before/after snapshot: 24 tokens, 30 old candidate rows, 24 root-scoped rows, 6 same-subject rows excluded); added caller-read checks and fresh attachment redirects. 294 tests pass; build OK. Real signed-out desktop/390px reply rendered with no overflow, attachment returned 200 image/png, wrong message returned 404, and the temporary token was deleted.
- [ ] Signed-in visual recheck of the newly staged patient/case/thumbnail/Shop screens remains blocked: the workspace owner has no matching auth account and explicit administrator minting approval is unavailable. These paths have code/regression/build verification, not a fresh signed-in visual certification in this pass.

## Current request — reliable media uploads everywhere (15 Nov 2026)
- [x] Plan PDFs: immediate local previews work; Model Analysis sections have in-card upload/replace/remove controls and retain manual table data.
- [x] Plan media: empty preset image, gallery, video and audio sections accept uploads directly; custom form media elements have real uploaders and signed/public rendering; audio uploads open their section.
- [x] Audited shared links, patient/case uploads, Quick Capture, aligner tracking, messages, file library, work orders and reusable preview/download paths. Fixed confirmed unsigned/expired references and legacy public-reply paths without changing access rules.
- [x] Failing-first PDF and plan-media checks added; message-resolution regression added. Desktop and 390px phone uploads verified for PDF/image/video/audio with no overflow; signed-in and signed-out saved-plan PDF/video rendering verified. No test plan was saved.

## Current request — plain, simple wording everywhere (12 Nov 2026)
- [x] Menu refresh after sign-in: clinic's switched-off areas (e.g. Inventory for Bekals) apply immediately, no page refresh.
- [x] Navigation words: side menu, phone menu, More drawer, quick search — everyday words; old names kept as search keywords.
- [x] Page titles and descriptions: every page header in plain words.
- [x] Jargon sweep: buttons, tabs, empty states, hints, dialogs — remove technical terms (module, entity, preset, lifecycle, CRM, Kanban, assets, ledger where unclear).
- [x] Friendly error messages: raw database/permission errors shown as plain sentences with a next step.
- [x] Verify: build, tests, signed-in walk of main screens as admin and a clinic user.
- [ ] Next wording pass (ready): deep admin screens (Data Checks, System Health, AI Settings, Knowledge Base review) still use some technical words; reword display text only.
- [ ] Next wording pass (ready): stored status words shown raw in a few less-used lists (for example production job history); show them with spaces like Activity History now does.

## Current request — mobile usability (31 Oct 2026)
- [x] Long message bodies, addresses and filters constrained; website body capped with independent scrolling and reachable Reply. Browser-only long-body fixture; no records sent or saved.
- [x] Messages added to mobile bottom bar and More with unread counts, preserving canOpen checks; signed-in navigation and real-thread back/composer verified.
- [x] Shared shrinkable layout, dialog bounds, page action wrapping and dashboard/inventory controls corrected. Signed-in Messages, Projects, Appointments, Inventory, Billing and Vendors checked at 390px; message dialogs at 320/390/768/1280px show no horizontal overflow. 18 focused tests pass; latest checks clean. This is not an every-screen/every-role certification.

## Current request — messaging improvements (29 Oct 2026)
- [ ] Sender info.portal.snaponbraces.com setup initiated; blocked on DNS verification (up to 72 hours). No further provisioning changes while pending.
- [x] Step 1 implemented: All conversations, Close, Escape and selected-card toggle; phone threads stay in Messages. Latest checks pass; signed-in click verification remains below.
- [x] Step 2 implemented: organisation-filtered shared archive/restore, bulk selection, tags and confirmed one-click archive of direct threads older than 90 days. No message deletion, automatic purge or new role grants. Four focused tests and query/selector checks pass; live schema exists.
- [ ] Step 1/2 end-to-end and post-change access parity: workspace transition removed minted session. Administrator session approval now unavailable; sign in in preview to continue. Before snapshot recorded permission 1450/522/e97f5cf900727881b7639c444be58a4a, project 80/19/f69c8ac2d059e514cffb90fa84b0b2ae. Clinic-owner write/read walk still required; no full certification.
- [ ] Step 3 inspected: existing reply buttons use scoped web links, not incoming email ingestion. Blocked on receiving mailbox/provider connection and approved retention/human-check configuration. Outbound-domain verification alone does not create an incoming mailbox; no unsafe public receiver or purge was added.

## Current request — complete remaining (22 Oct 05:38 UTC)
- [x] Atomic consent signing: doctor witnessed signature saved/read back, linked draft signed, public verification accurate; missing witness/invalid OTP/status-only signing/content edits rejected. Project/permission parity unchanged. 250 tests pass. Email delivery and signed-print role read remain open.
- [ ] Continue dispatch permissions and historical reconciliation in separate turns; do not combine access and financial changes.
- [ ] Broader role/revocation/recovery checks remain evidence-gated; service classification and retention require user decisions.

## Current request — complete all remaining (21 Oct 04:25 UTC)
- [x] Repair atomic receipt posting (0060–0062): legacy proof fails, atomic proof passes with rollback; administrator UI $5 save/reload and concurrent $2/$3 payments plus duplicate retries yield exactly three receipts/$20 balance on isolated SB-2026-0003. Draft issuance and historical documents preserved; 245 tests pass/build OK. Non-admin writer walk remains open.
- [ ] Complete consent signing and dispatch-role access in separate isolated turns under the binding one-money/access-change rule.
- [ ] Reconcile remaining workflow, monitoring and recovery gates; retain explicit user decisions and do not certify untested flows.

## Current request — complete pending (20 Oct 06:28 UTC)
- [x] Delivery repaired via atomic invoker-RLS transaction (0057–0059). Legacy write test fails; atomic test passes for two projects, retry, stale-job rollback and unchanged invoice count. Retained workflow job reads delivered after browser confirmation/reload. Full parity 3,410 cells / 1,119 grants byte-identical. No role grants changed.
- [x] Saved consent reopened with correct clinic; Print & save opens a correct-clinic print window. Blank structured fields remain unfilled and are not certified. 243 tests pass; latest application result build OK.
- [x] Remaining blockers investigated and recorded in docs/readiness-pending-followup.md; not full readiness certification.
- [ ] Historical payment reconciliation: atomic new posting repaired, but retained SB-2026-0002 still has stored $30 versus receipt-derived $25. Reviewed exact-ID correction and non-admin writer role walk remain open; no bulk historical changes.
- [x] Consent signature persistence repaired above. Earlier missing-grants diagnosis was incorrect; signed-print visibility across roles remains unverified.
- [ ] Dispatch-role write proof: existing production_jobs UPDATE excludes dispatch; invoker transaction fails closed. Do not widen access within this delivery change.
- [ ] Broad go-live proof: all-role transactions, shared media revocation, offline recovery, monitoring and restore drills remain open. Email/MIME/retention/legal configuration and catalogue eligibility decisions require user input; no invented configuration.

## Current request — continue (19 Oct 08:30 UTC)
- [x] Consent identity corrected on Render and Generate: linked clinic/doctor/lab, patient-scoped plans/options, no platform fallback. Four tests failed before/passed after; 241 tests passed; administrator Render/Generate/save and SQL readback show ZZ Test Clinic. Historical drafts unchanged. Reopen/print/full-field proof remains unverified. See docs/consent-identity-verification.md.
- [ ] Remaining isolated fixes: receipt reconciliation and signature persistence. Delivery corrected in the current request; full readiness remains unconfirmed.

## Current request — proper readiness fixes (19 Oct 07:27 UTC)
- [x] Dispatch billing corrected (0056): no duplicate fulfilment invoices. Two rolled-back live dispatch tests failed before and passed after; original seller/bill signed-in readback passed; 237 tests pass. See docs/db-direct/2026-10-19-dispatch-billing.md.
- [ ] Continue isolated receipt reconciliation, delivery propagation and consent corrections after this billing proof. Broader readiness gates remain evidence-gated.

## Current request — approved links and remaining workflows (19 Oct 06:23 UTC)
- [x] Six real projects linked to Snapon Braces; designer signed-in readback passed. Probe returned 1,000 capped cells: six expected project gains, not full parity certification.
- [x] Test production stages and delivered shipment survived refresh. FAILED connective flow: job stays dispatched/completed, shipment patient_id NULL.
- [~] $5 test receipt saved and detail reads $25; FAILED persisted parity: invoice balance_due still $30/status draft.
- [x] Appointment created for ZZ Dr Test 22/10/2026 11:30; refreshed patient list and SQL readback passed.
- [~] Consent drafts saved; FAILED witnessed signature persistence (zero rows, missing grants/access concerns). Clinic placeholder incorrectly uses platform branding. Full field/print proof outstanding.
- [x] Evidence and limitations recorded in docs/readiness-workflows-2026-10-19.md; 237 tests passed. No blanket readiness claim.
- [x] Future duplicate creation stopped (0056). Prior accidental ZZC-2026-0001 draft retained unchanged; do not issue.
- [ ] Subsequent isolated fixes: receipt persisted reconciliation, consent grants/policy/signing, shipment job/project delivery propagation, clinic consent identity. Waits on preceding money/access correction under one-change-per-turn rule.

## Current request — test world + full signed-in role walk (18 Oct 16:02 UTC)
- [x] Test world created: ZZ Test Clinic (clinic, prefix ZZC), ZZ Test Distributor (company, no doctor, ZZD), 13 @kdx.test logins (clinic owner/doctor/reception, distributor owner/front desk, 8 internal roles). Billing tests use real SB series (user choice).
- [x] Signed-in walk: 13 roles x 38 screens desktop — zero page crashes; clinic/distributor owner, reception, doctor spot-checked with screenshots.
- [x] Fixed: new organisations now get their own clinic/lab/company record (0048) — previously people added to a new org had nothing to link to.
- [x] Fixed: add-a-person now also writes the organisation membership (0049) — previously people were linked only to the record, so module switches and client-only rules skipped them (clinic reception could manage the global catalogue). Parity before/after identical; all real people already had both rows.
- [ ] DECISION: brand-new clinic/distributor cannot get its first person until a project exists (zero-access guard); a Shop-only distributor never would.
- [x] Every organisation except the one marked internal (Snapon Braces) is now a client, whatever its type (0050). Parity identical; distributor staff refused catalogue editing, still order.
- [x] Snapon Braces marked internal (0050).
- [ ] NEXT (own access change): allow adding people before the first project when the org has Shop or another area on.
- [ ] Phone-width pass of main screens for clinic roles.
- [ ] End-to-end case → plan → approve → production → dispatch → invoice, and Shop order, as the test clinic.
- Finding: Snapon Braces org is kind=lab, so the client-org guard treats it as a client — internal staff can't be its members. Needs user decision (kind company vs keep global-only staff).

## Current request — structured organisation service setup (18 Oct 11:09 UTC)
- [x] Pricing preview parity: standard fees shown in organisation currency with labelled market/workspace fallback rate; custom currency retained, missing price/rate shown unavailable. Nine focused tests passed, preview build OK; authenticated INR Finance data and market rate rendered without page exceptions. Session confirmation overlay prevents full visual certification; no prices/invoices changed. Save-time billing parity remains a separate flow proof.
- [ ] Module-driven service eligibility with exclusions: live schema review, before/after parity, server enforcement across all pickers and writes; do not silently classify untagged catalogue rows or reinterpret inactive prices as exclusions.
- Live catalogue review: 323 procedures and 22 services have empty module tags; other tags use legacy names (case_requests/billing/financial). Classify/migrate deliberately before switching on filtering, or existing services disappear. Existing inactive price rows mean fallback, not service exclusion.
- User chose review of proposed assignments before filtering; current availability remains unchanged until approval. Prepare clinical/B2B/general-fee groups and flag ambiguous services individually.
- Preliminary review saved in docs/organisation-service-assignment-review.md: 374 loaded rows include duplicate/similar services and legacy tags; case-category fees are omitted by the current pricing query. Complete ID-level proposal and explicit approval required before catalogue changes.
- [~] Organisation-specific XLSX: read-only review export added with org binding, all loaded rows, FX formulas/source and custom currency retention; global exports unchanged. Preview/import/atomic authorised apply still pending eligibility classification and enforcement. Export is not a service allotment list.
- Export proof (18 Oct): 12 focused tests passed; authenticated Finance download contained 374 org-bound rows; 748 formulas recalculated with zero errors; no page exceptions and preview build OK. XLSX skill used for formula verification. No stored prices, permissions or historical bills changed.
- [~] Unified creation workflow (0043 create_organisation_guided): 4-step wizard — kind incl. company, reviewed module set written explicitly for every module, billing details, Twigatech confirmation, owner; one all-or-nothing save; duplicate prefix refused. 5 tests. Open: service allotment step (waits on approved service assignments); browser walk of a real create.
- [x] R1 plan immutability (18 Oct 12:05): approval locks plan + sections in the database; Start revision clones to revision N+1; approving it supersedes the old one. Self-test 17/17 pass, rolled back, 7 live plans untouched (no backfill — they stay unlocked until approved). Quick-capture 'attach to plan' was always failing (invalid section kind) — fixed.
- [ ] Final role/module/organisation transaction matrix and previous readiness gates below; no blanket readiness claim.
- [x] Offline 12-hour expiry (18 Oct 11:46): snapshots ≥12h (or future-dated) refused on read even offline; sweep at sign-in and on reconnect. 13 offline-cache tests pass (3 new). Browser proof of the reconnect sweep not yet done.

## Current request — continue toward use readiness (18 Oct 09:34 UTC)
- [x] Shop seller selection control and frozen inheritance shipped across signed-in/shared ordering and approval. Signed-in real basket refused absent seller; invoice count stayed 9, Shop documents 0; 28 focused tests passed and buyer-as-issuer fault failed. No historical correction or guessed seller. Evidence: docs/shop-seller-readiness-2026-10-18.md.
- [ ] Shop positive save/order/approval readback BLOCKED on actual seller selection + legal name/address/prefix; no supplying-lab org exists. Administrator chooses through Organisation Profile/Finance; never select a clinic arbitrarily for testing.
- [x] Case conversion bills from the supplying lab's typed organisation (lab-seller.ts): legal profile frozen, issuer_org_id written, sequence-backed seller-prefix numbering, billable conversion refused without complete seller (0042 turn, 18 Oct). Clinic-to-patient draft selection and direct non-draft INSERT guard remain open.
- [~] Step C partial (0042): receipts accounts UPDATE/DELETE invoice-scoped; production_jobs SELECT scoped for doctor/clinical/lab/customer_agent; audit_logs already domain-scoped (no change). Open: archive financial reader, non-admin role walk.
- [ ] R1 follows Step C. Step A waits for the user-provided non-admin account.
- [ ] Remaining go-live gates: sharing/media revocation, offline TTL, monitoring and restore proof; legal and email deferred, not certified.

## Current request — continue AC sequence (18 Oct 09:01 UTC)
- [x] AD1–AD3 answers delivered: Pan Dental buyer snapshots name the clinic; prior blanket B2C classification is invalid. Conversion creates one service invoice. AC2: eight audit entries, none proves delivery. AC3: 106 direct public policies/44 tables; 32 direct/44 transitive functions; 123 transitive policies = 117 public + 6 storage. Earlier 73 omitted INSERT/DELETE.
- [ ] Seller authority confirmed: superadmin configures Shop seller; case services default to supplying lab billing clinic. Actual Shop selection and lab org link remain user configuration dependencies; do not infer buyer/operator or mutate historical bills.
- [ ] Step C: receipts → production jobs → audit logs → archived-project financial reader, one access change per turn with parity proofs.
- [ ] R1 follows Step C; Step A remains blocked on the user-provided non-admin account.
- [ ] Test-record row corrections remain pending exact-ID approval; “continue” does not approve all 10 discovery candidates.

## Current request — AB1–AB6 use-readiness review (18 Oct 08:41 UTC)
- [ ] AB1: Shop/shared-Shop seller snapshot implemented 18 Oct; positive live walk awaits actual seller. Step B direct non-draft INSERT guard remains open until case conversion and independent patient-billing seller paths are coherent.
- [ ] AB2: active-project predicate plus separate historical financial SELECT; current 106 direct/123 transitive policies and 32 direct/44 transitive function callers supersede 73-policy claim.
- [ ] AB2 Restore: separate bug; non-admin archived-project SELECT prevents existing Restore UPDATE targeting rows. Needs dedicated authorised/audited path.
- [x] AB3: nine live documents reviewed: four drafts blocked on name/address; four already-sent incomplete documents and retired test bill untouched. Estimate draft→sent/approved covered; direct sent/issued INSERT bypasses guard.
- [x] AB4: live plan 727e17bf-0f09-455d-9ff2-27d170a4de6b; phase 1f19f479-598b-435a-8238-d54f89a165c9; project d4036ccf-29f9-401a-9649-a7c52ea5498f. Plan/phase is_deleted=false. Claim that quoted phase ID was wrong was incorrect.
- [x] AB5: approved row edits use managed data-write tool, not DDL migrations/restricted shell; no production data changed.
- [x] AB6: docs/test-data-teardown.md saved; admin-only read-only candidate list verified at /admin/health with injected administrator session: 10 candidates, exact retained phase/plan present, no page errors. Eight focused tests passed; latest preview build OK. No cleanup performed. Scope is bounded, not full orphan/storage scan.
- Readiness is evidence-gated, not sprint-gated; legal/country compliance and email remain deferred, not certified.

## Current request — W1–W3 attachment (17 Oct 14:11 UTC)
- [x] W1 diagnosis: live BEFORE UPDATE guard rejects any patient_id change by non-author/non-admin, including own draft existing-project selection; INSERT is not covered by that trigger. No evidence establishes historical failed-submission counts.
- [~] W1 trigger deployed (0040): owner may relink own unsubmitted/unconverted draft to an accessible project; conversion stays staff-only. Non-admin save/readback + denied cross-clinic + denied conversion proof still owed.
- [x] Query-cap: ProtectedRoute flag query bounded; baseline now stores per-query signatures (234). org-prices.ts was already bounded (.limit(2000)) — earlier claim wrong.
- [ ] Y1: ZZ E2E plan 727e17bf + phase 1f19f479 are NOT soft-deleted (patient archived). Must be excluded from R1 revision-1 backfill or soft-deleted with approval.
- [ ] Y3: production_stages(36), shipments(1), audit_logs(77), agent_alerts(3), provider_booking_settings(1), preset_versions(8) are NOT empty; only vendor_orders and preset_sections are 0. No usage gate exists. Re-scope into sprint 2.
- Sprint plan: S1 = A–E; S2 = broad-role tables + storage.objects + full shared-link sweep; S3 = password policy, uptime/alerting, Uganda template (legal values), sensitive-read audit, restore drill.
- [ ] W2: close query-cap gate, exercise billing profile save and separate merchant-details guard, and verify emitted service-worker plus offline revocation/expiry behavior.
- [ ] W3: current clinic/doctor/lab transaction and cross-tenant checks explicitly unverified pending user-provided non-admin account; administrator page reads and unit tests do not substitute.
- Sequence: W1 diagnosis → W2 answers → R1 lineage/functions/UI/locks last; existing-row backfill requires separate approval.

## Current request — signed-in readiness check (17 Oct 13:46 UTC)
- [x] Signed-in administrator read walk: 36 navigation pages returned 200, no page exceptions or visible generic errors; identity queue screen/read verified at 0 open reviews. 191 tests passed. Query-cap lint fails at 235 versus baseline 234; service-worker check skipped without emitted output. This is not transaction or all-role proof.
- [x] Project monitoring checked against live SQL: case-draft patient-link guard defect supported by current function; organisation billing helper already uses both arguments, so reported missing-argument defect is stale at live-definition level (successful save still untested).
- Legal/country compliance and email configuration are deferred by the user; neither is certified by this technical check.

## Authoritative correction — 17 Oct attachment
- [x] Identity queue: admin-only open count linked to /admin/identity; realtime plus periodic refresh. Three focused tests pass; signed-in admin screen and zero open count verified 17 Oct. Nonzero badge/live realtime transition still unproved without a controlled fixture.
- [ ] R1 order: lineage columns → create_plan_refinement + approve_treatment_plan → all authoring UI/callers → lock triggers LAST → separately approved revision-1 backfill.
- [ ] Broad-role sweep: production_jobs, receipts, production_stages, shipments, vendor_orders, audit_logs, provider_booking_settings, preset_sections/preset_versions, agent_alerts. Receipts cross-clinic UPDATE/DELETE is a before-first-clinic blocker. Do not substitute correctly scoped inventory_items or unrelated tables.
- [ ] Full 13-family public-link sweep includes /v/:id and /aligner-confirm; check media and actions, not just page loads.
- [ ] Before first clinic: controller-approved written retention/deletion policy, record classes, legal holds, backups, request handling and jurisdiction-specific periods. Legal confirmation required; no invented periods.
- [ ] Automated purge jobs are separately deferrable; no purge before approved policy and legal holds.
- [ ] Sensitive-read database auditing is a separate pre-clinic control, not deferred edge Logpush; direct browser REST bypasses the app edge. Historical access remains unproven.
- [ ] Backup constraint: daily snapshots imply nominal up-to-24-hour RPO, no PITR; verify newest UTC snapshot in Cloud rather than promise age. Separate storage backup and recovery test required.
- [ ] External uptime/error/auth-denial alerting remains a go-live gate; email stays with user. Dormant cleanup, /book/ceph removal and shadow ledger work stay parked.

## Current request — billing correction sequence + security track (Oct 15)
- [x] Pass 1 companion guard deployed (0039): direct portal reads/actions, media/uploads and derived bookings; archived-token refusal proved through actual anonymous RPC + server functions; active portal opens; access fingerprints unchanged. No patient backfill.
- [ ] Pass 1 remaining live proof: controlled PIN/expiry/token-rotation fixtures and successful derived booking/action readback; no production sign-off from unit tests alone.
- [ ] S2 map all patient link families and define the single stop-access action; Pass 2 access-checked media delivery must invalidate subsequent media requests, not merely shorten signed URLs.
- [x] S1 patient_portal_summary public execution revoked; internal service only (0038).
- [x] Step 1 FX — column meanings documented, amount_base NOT NULL; old dual-write dropped permanently
- [x] Step 2 structured place of supply (country NOT NULL deferred to 5a)
- [x] Step 3 state machine, narrow soft-delete exemption, void_unpaid_invoice, GUC removal
- [ ] Self-tests: user runs both; then fix fixtures to USD/real rate and re-run (FX refusal proves FX guard only)
- [ ] Step 4 parameterised clinic master data, merchant details, 0034, draft-leave guard (approved; waits on legal values from user)
- [ ] Step 5a callers to structured columns + fix export CHECK (not yet approved)
- [ ] Step 5b drop legacy place of supply column (after 5a live with zero readers)
- [ ] Step 6 credit note refactor + app.credit_note_issue GUC removal + tax vectors 1, 2, 4 (not yet approved)
- [x] Pan Dental bills USD — 0001/0002/0035 unchanged
- [x] Security: storage — own-folder policies dropped, product image writes on can_manage_catalogue
- [ ] Security: storage MIME allowlist — user sets in backend settings; client-side check is the only control until then
- [ ] Security: AAL2 enforcement — built, OFF; waits on sole superadmin's own TOTP + 10 recovery codes; no second admin required
- [x] Security: soft-delete RLS Option A (30 restrictive policies, admin bypass)
- [x] Security: appointments three cross-tenant policies + patient-request fix
- [ ] Appointments: real insert walk as Pan Dental clinic user; expiry alignment on patient read/cancel policies (SQL to post first, deliberate access removal)
- [x] R2 B-0 form sends ids; B-1 company_id; B-2 caller-scoped validate/resolve + invoker trigger (F1 typed checks), reception@ proof passed
- [x] R2 B-3 conversion gate + distinct rejected-ID reasons; real reception form submission resolved The Esthetic Zone + Dr. Kartik IDs (lab/company empty, no queue entries)
- [x] F2 case_requests reads use typed active entity IDs only; parity 1,359 cells unchanged, 56-cell case matrix unchanged; reception reads own test case, not Pan Dental
- [x] Negative checks: forged unaffiliated doctor nulled + queued unaffiliated_id; NEW defect found+fixed: submitters could mark own request converted — now staff-only (0037)
- [x] J1 core walkthrough: reception submission + appointment; admin conversion + $15 USD invoice + publication; signed-out report/image; invoice voided, project/request/job/appointment archived (17 Oct). Retired INV-2026-0036 retained by design.
- [x] J1 archived-report defect: reproduced clinical report/image leak after archive; report/phase/journey now fail closed on archived parent before signing media; focused regression and signed-out browser proof passed; parity unchanged.
- [ ] J1 remaining: scan/video/PDF, companion/phase/journey/Shop links, PIN/expiry/revocation, notifications/email, and signed-in plan image failure (public image works); complete before claiming full readiness.
- [ ] R1 plan immutability next: lineage cols -> refinement/approval fns -> UI -> lock triggers; no production backfill without explicit approval
- [ ] production_jobs RLS after R1; dormant-table policies/storage.objects deeper sweep parked per latest sequence
- [ ] Bucket MIME configuration: all seven remain NULL; bucket caps verified exact. Native managed update tool exposes size/privacy only, not MIME; storage.buckets SQL unsupported. Requires supported platform MIME configuration capability, not another dashboard assumption.
- [ ] R3 public route evidence matrix (first column: filters soft-deleted rows; /report/:token first). estimate-resolve guard done.
- [ ] Email domain: user will reconfigure info.portal.snaponbraces.com in the other workspace

## Current request — sharing links + full application check (Oct 11)
- [x] Share menu visible to anyone allowed to manage links, even before a link exists (create link from there)
- [x] Fresh share links for Sameera, Rhea, Vivaan (project, phase, published plan); companion and plan report pages open
- [x] Automatic gates: 144 tests, 10 consistency checks (2 over-baseline queries fixed), type check clean
- [x] Page walk: all 71 pages as administrator (no errors) and as Dr. Apeksha (admin, lab, finance, stock, production pages correctly refused; other clinics' projects refused)
- [x] Linked Sameera/Rhea/Vivaan to a new clinic record for Dr. Apeksha's practice
- [ ] Organisation owners cannot add a clinic record to their own organisation (refused by the database although its message says owners may) — needs a decision
- [ ] Rhea's and Vivaan's photos/files still missing (waiting for uploads)
- [ ] Remaining: walk each other role and Circle the same way
- [ ] Complete clinical, appointment, production, dispatch, inventory, billing workflows with saved results and cross-page updates
- [ ] Messages, replies, email delivery, notifications, badge counts; uploads, public links, offline recovery, exports, imports

## Current request — Sameera media and project controls
- [x] Restore seven matching photos and add the extra profile photo to Sameera’s private case attachments.
- [x] Compare Sameera and Linda project buttons: all three imported projects/phases/plans have no share tokens; existing page hides sharing controls without tokens. Practice settings are not the cause for the administrator. Fresh links require deliberate re-enabling.

## Current request — doctor attribution and catalogue usability
- [x] Doctor-wise consumption via procedure performer; doctor filter on stock movements; stock ownership and incentives unchanged.
- [x] Variant images and labelled galleries, compact grid/list views, flexible search across category, SKU, descriptions and variant details.
- [x] Catalogue audit: 29 missing SKUs filled with internal codes; all products have descriptions. Bite Jig has no category (needs user choice).
- [x] Regression tests (144), linters and admin browser checks passed. A real doctor-attributed procedure deduction is still untested (no live procedures exist).
- [ ] Apeksha migration paused at user's request; requires source export if resumed.

## 0. Write-path corrections (found by proving the task picker, Sep 2026)
- [x] Step 0: task create/update requires project access for BOTH creator and assignee; empty-remix low-access write proof refused; parity unchanged
- [x] Clinical notes, findings and procedures require provider project access; production requires project access except the explicit named designer/technician case
- [x] Fix dead-end alert links: alerts now open the project, plan, invoice, job, case or section they refer to (/inbox only when there is no reference)
- [x] Delegation record (tasks, plans, phases) — one table, trigger-refused when either side cannot see the project; append-only history; grid switch delegation.assign (coordinator, doctor)
- [x] Assignment notifications + decline loop wording seeded (delegation.assigned / declined / updated); receiver told on hand-over, giver told on outcome
- [x] Two chips on the existing work list (On my plate / Handed out by me) — no new screens
- [x] Hand-over control mounted on project tasks, phase headers and the plan header
- [x] Accept / Done / Hand back buttons for the receiver on the hand-over row
- [x] Hand-over access check now lets administrators hand over on any project; refusal still proven for a user without access
- [x] Grid defaults extended: designers may move their own production jobs; receptionists and production leads may hand work over. The hand-over checkbox is enforced in the database, not only hidden in the screen.
- [x] Production stage strip now refuses stale or inaccessible moves before writing stage history, alerts, or audit entries.

## 1. Foundations

- [x] Seed permissions grid (13 roles × route/feature rows) — grid is currently empty
- [x] Import CLEAN catalogue (findings, procedures, services, fees, taxes, discounts, request types, work orders, plan presets, inventory, tags, consents)
- [ ] Pre-fill missing catalogue sheets (expense items + BOM + lexicon still open; tags/consents done): expense items, tags, consent templates, procedure BOM, lexicon (283 terms)

## 2. Workbook round-trip (one file in / out)
- [x] Bulk workbook extended with Organisations, Records, Circles, Lexicon sheets (round-trip verified; removals archive, never delete)
- [ ] People/logins, Role bundles, Permissions grid, Assignments, Projects sheets — deliberately kept out of the generic workbook; need invite + access-safe flows
- [ ] Dry-run preview (create / update / delete / blocked) before Apply
- [ ] Download-with-live-data for bulk edits

## 3. Inventory
- [x] Stockrooms: central lab vs clinic stock, scoped access, lab-job and procedure consumption routed to the right stockroom
- [x] Stockroom picker + "Order from Shop" on low stock
- [x] Doctor/receptionist inventory page grants already live; fixed desktop/More navigation to follow inventory permission instead of internal-production/assets gates
- [x] Reorder search reads Shop query; stock movements and variance limited to selected stockroom; clinic bulk import hidden until organisation-safe
- [x] Delivered shop orders add into the clinic stockroom ("Received" on My orders, once per order, server-checked)
- [x] Storefront: link options to central stock; choose which organisations see each product (enforced on Shop, links and ordering)
- [x] Multi-organisation shoppers pick which clinic stockroom receives a delivery
- [x] Item-request approval: choose visibility and stock link
- [x] Confirm email sending for info.portal.snaponbraces.com
- [ ] Esthetic Zone end-to-end test entries across modules
- [x] Dr. Kartik signed-in Shop, My Orders and Esthetic Zone Inventory read walkthrough; no page errors. Corrected My Orders local-currency display using frozen FX.
- [x] Repair inventory navigation role-map drift detected by lint-route-access without altering existing module grants.
- [ ] Consumption recipes (Procedure_BOM) proposed for review
- [x] Stock take: expected vs counted, variance, single reason-stamped correction entry
- [x] Variance report (recipe vs manual vs count corrections)
- [x] Live search on Use / Restock item pickers

## 4. Consents
- [x] Import uploaded orthodontic consent as a template with placeholders
- [x] Fill-in blanks: auto placeholders vs manual-entry fields
- [x] Same treatment for other consent types

## 5. Counts and surfaces
- [x] De-duplicate Messages / Notifications / Inbox — each item counted once
- [x] Recipient badge (entity or email) in thread list and sent thread
- [ ] Direct-message email delivery verified

## 6. Sweeps
- [x] Live-search sweep on all pickers (baseline at zero; 116 live-data controls reviewed, growing lists converted)
- [x] Render sweep: 70/70 pages open clean as admin (docs/role-walk-and-render-sweep.md)
- [x] Per-role walk against the grid: 234 switches, 12 roles, zero divergence (signed-in walks pending real logins)

## 7. Guide
- [x] Step-by-step registration guide with purpose/impact — docs/setup-walkthrough.md (+ linked from user manual §19)

## Automation + money fixes (done this turn)
- [x] Delivery rules seeded (event_reactions) — plan approval now spawns a production job; proven end to end with a throwaway project, then removed.
- [x] Wake-on-event: emit_event nudges the dispatcher immediately (15s throttle); hourly backstop cron for dispatcher + agent pulse. Background key stored in public.task_keys (service-role only); routes accept CRON_TASK_KEY or that key.
- [x] Shipping cost in a foreign currency: shipments now carry cost_base_currency + cost_fx_rate; trigger refuses a rate-less foreign cost instead of booking 1:1; cost/currency fields added to the dispatch form. Vendor-order defects were already fixed.
- [ ] Cron jobs point at the published URL — automation starts working once the app is published.
- [ ] Multi-writer payload shape guard (10th lint script).
- [ ] Email sender domain (user), fees/presets/inventory-recipe imports (user).

## 8. Clinical workflow repair
- [ ] Make direct and chart procedure creation prove a saved row and show actionable refusals
- [ ] Allow proposed plans to be edited; reconcile safely across un-finalize/re-finalize without duplicates
- [ ] Make Start/Complete verified transitions with no false history or notifications
- [ ] Expose completed-procedure billing and task/hand-over actions according to the Grid
- [ ] Make voice-note review usable on mobile
- [ ] Group clinical notes and procedure activity into clear accordions without deleting audit history
- [ ] Verify desktop/mobile, permissions, billing, notifications, and error-free rendering

## 9. Full-application production readiness pass (Sep 2026)
- [ ] Re-seed the demo project spine and KEEP it live for the user to inspect
- [ ] Walk every module with real data: catalogues, presets, knowledge base, aligners, appointments, inventory, kanban, tools, inbox/messages/notifications, estimates, billing (all sections), shop, workspace setup, signups, archives, backup/restore, activity logs, health, critical transitions, templates, consents, placeholders, orders, vendors, assets, network, command centre
- [ ] Mobile walk (384px) of the same surfaces — no overflow, buttons reachable
- [ ] Live-search consistency check on every picker touched
- [ ] Fix every error/gap found, one at a time, no regressions
- [ ] Gates: typecheck, vitest, all 9 lints, build clean
- [ ] Sender/email domain configuration stays with the user (deferred by request)

## 10. Signed-in role walk (Sep 2026)
- [x] 14 labelled test logins (test.<role>@inkd-test.local, "ZZ TEST" orgs/records) linked to test clinic/lab; 11 roles walked desktop + phone
- [x] Invoices/estimates in foreign currency refuse a missing rate; rate frozen and shown with USD equivalent
- [x] Invoice lines in older formats no longer read as zero
- [ ] Decision: coordinator estimates (nav lists it, Grid refuses)
- [x] Trusted backend may create clinic/doctor/lab records (must name organisation)
- [ ] One locked test invoice (TEST-INV-PAID) keeps its pre-rule 1:1 rate
- [x] ~235 protected routines closed to not-signed-in visitors; public link routines kept
- [x] 11 role presets (Preset · …) added on top of base roles
- [ ] Decision: coordinator estimates (view-only recommended)

## 11. East Africa, guardian consent, coordinator estimates (done)
- [x] KES/TZS/UGX/RWF/ETB currencies; M-Pesa / Mobile Money payment (transaction code required)
- [x] Live market FX proposal, frozen on invoice/estimate with source; admin currency card in Settings (workspace + per-organisation currency)
- [x] Save-time FX resolution across invoices, estimates, expenses and automatic invoice paths; authorised custom rates win, otherwise live then workspace fallback; source/time and USD base amount stay frozen
- [x] East African dial codes and countries
- [x] Parent/guardian signing for under-18 (enforced in database), printed guardian signing space
- [x] Coordinators: estimates view-only by default; "New estimate" grid switch = create/edit

## 12. Governed Knowledge Base and internal Knowledge Engine
- [x] Separate citable references, terminology, and internal AI guidance (kb_internal_guidance, restricted store)
- [x] Add approval/version/review/supersede/archive lifecycle with append-only kb_history
- [x] Enforce Knowledge permissions (view/create/edit/review/approve/administer + internal_ai) on UI, server functions and data rules
- [x] Consolidate the Knowledge Base; retire the old user-facing Engine ingestion page (/agent/ingest redirects)
- [x] Add private durable source handling (kb-assets path + short signed links) and traceable citations (title, version, section, effective date, review warning)
- [x] Wire explicit purposes: Resources + Command Center = reference_answer; plan references = clinical_reference; voice/extraction = internal guidance only
- [ ] Quick Capture knowledge candidates still to wire (no surface requests knowledge there yet)
- [x] Restore visible admin Settings entry; both feature flags created and left OFF
- [x] Role walk (coordinator/doctor/production/accounts): grid now truly decides; drafts unanswerable; self-publish refused; internal guidance invisible
- [x] Mobile walk of both Knowledge screens (390px, no overflow, no errors)
- [ ] Org-owner and Circle-shared answer test still outstanding
- [ ] Archive the two demo knowledge documents before production activation


## 13. Ambient capture → multi-section EHR (Quick Capture upgrade)
- [x] Extend capture review extraction: prescriptions, billing (total/paid/method/currency), follow-up, spoken patient name
- [x] Real writers for prescriptions, invoice + payment (FX frozen at save via services/billing), follow-up booking link
- [x] Ambient continuous dictation in Quick Capture (auto-restart, transcript accumulates)
- [x] Suggested patient must be confirmed, or overridden to create a new project (active plan/case badge shown)
- [x] Copy follow-up booking link (no WhatsApp/SMS sending — not linked)
- [x] No voice readback (declined)
- [x] Gates: typecheck clean, 101 tests pass, build OK
- [ ] Desktop + phone walk of the ambient review flow (needs a signed-in session)
- [ ] Domain reconfiguration in the other workspace stays with the user

## 14. The Esthetic Zone clinical workflow
- [x] Separate patient lab work (pre-approved, immediate vendor dispatch) from materials/consumables/other purchases (HoD/admin approval)
- [x] Purchase requests: draft, submit, approve/reject/request changes, order, receive into stock, notifications and audit trail
- [x] Configure The Esthetic Zone and its four named team members (Kartik + Vasudha owners)
- [x] Reception invoice-edit reason and confidential audit diff
- [x] Doctor-own calendar default; reception/admin all calendars
- [ ] Procedure consent and BOM state indicators

## 15. Client service fees, shop ordering and alerts
- [x] Reconcile and seed 25 case-request services with required inputs and USD fees
- [ ] Confirm case conversion links plans, production work and frozen-USD billing
- [x] Acknowledge case/order creators; alert organisation owners and admins in-app and by email
- [ ] Verify My Orders and cross-clinic isolation as Pandental and The Esthetic Zone users

## 16. Go-live: real logins
- [x] Pan Dental: Joan and Dr. Tom on real emails and passwords; practice details saved; Joan manager (no invites), Tom owner; Pan Dental test cases removed
- [x] Shared pandental@ front-desk login removed; all test projects across organisations deleted; Joan +Coordinator, Tom +Doctor so they can start aligner tracking
- [ ] Real emails for other organisations (user will do later)
- [ ] Walk aligner tracking + patient link as Joan on the first live project

## Shop item requests (Oct 2026)
- [x] Shoppers can ask for one or more items not in the Shop (name, category, details, qty, expected price + currency, links, photos); private to them + shop managers until approved.
- [x] Shop managers review under Storefront → Item requests: edit name/category (or new category), set USD price, approve (adds to Shop) or decline with reason; requester notified in-app + email.
- [x] Multi-role permission union fixed in has_permission (DB) and PersonAccess / signup approval / user archive.
- [x] Joan's internal Coordinator role removed; she is Clinic + Pan Dental organisation admin.
- Note: shop_item_requests table and has_permission union were applied directly (migration journal blocked by an older pending change) — re-add if the DB is rebuilt.

## Client roles + switchable service modules (Oct 2026)
- [x] aligner_tracking permission (doctor, clinic, coordinator); aligner RLS + 4 aligner functions use it; aligner_changes policies tightened to project access.
- [x] Pages follow org module switches (SQL route_module + client routeModule).
- [x] Org switches: case_planning, aligner_manufacturing, aligner_tracking, storefront seeded on for both orgs (Organisation → Modules).
- [x] Internal roles blocked for client-org members (DB trigger guard_internal_role_for_clients).
- [ ] Changing the role of a person who holds two roles via user management still assumes one role — handle when needed.
- Note: all of the above applied directly to the DB (journal blocked) — re-add if rebuilt.

## Production-readiness corrections (Oct 6, approved)
- [x] Oct 10: desktop/phone page walks as Joan and Dr. Kartik; corrected clinical notes chooser to share the existing notes permission and clinical module switch; roles and organisation switches unchanged.
- [x] Oct 10: rechecked Dr. Kartik's clinical notes chooser after the correction: opens normally, empty project list, no browser errors; added list/detail access regression checks.
- [ ] Oct 10: finish administrator/reception/multi-role transaction walkthroughs and cross-tenant adversarial checks; do not treat page-load checks as end-to-end proof.
- [ ] Oct 10: confirm a real request's notification recipients and email dispatch; sender domain currently not found in the active workspace.
- [x] Multi-role administrator checks repaired in user creation, asset deduplication, legacy cleanup and clinical catalogue tools; four before-fix failures now pass, 29 focused tests pass and build OK. Access-setting fingerprint unchanged (1,164 rows); resolved-access probe unavailable to query caller.
- [ ] Signed-in administrator write/read walkthrough: blocked because requesting account has no matching app login; requires signing in through preview. No users, roles or records changed for testing.
- [x] App-email sending now refuses anyone not signed in (was open to the internet).
- [x] Email recipients: administrators may email any address; everyone else only addresses tied to records they can see (profiles, entity contacts, project patient contacts), fail closed.
- [x] Catalogue (products/categories/options/price-list links) and item-request review: admin or internal staff with Shop · manage only (can_manage_catalogue); client members always refused.
- [x] Invoice and receipt writes require invoicing create/edit (with module switch) at the database.
- [x] Request photos in private storage with signed links; approval atomic; archive/restore; admin photo delete and permanent purge.
- [x] Person page: "What they can use" — every module with live enforced level and per-action detail; all roles shown; add/remove roles from the page.
- [x] Align explicit permission-exception precedence with live enforcement: specific override, general override, then role grants; seven focused cases pass, access-setting fingerprint unchanged.
- [ ] Align organisation context and loading/error behaviour across all access surfaces; verify signed-in write/read parity (preview sign-in needed).
- [ ] Correct setup readiness signals and verify desktop/mobile role and module combinations.
- [ ] Verify live email delivery after the user restores the sender domain (user dependency).

## Multi-organisation expansion (Oct 12, approved plan)
- [x] Production-job bills: keep case-request service fees (app-wide, per user decision)
- [x] Phase 1: per-organisation bill numbering + legal/tax print header (Finance tab → Billing details)
- [x] Phase 2: Shop prices per organisation (set by internal team; single-org shoppers)
- [ ] Phase 3: provider-specific case request fees (user said keep app-wide for now — confirm before building)
- [x] Doctor shares per clinic: rate cards were already per organisation; a doctor can now hold active terms at several organisations
- [ ] Per-clinic appointment hours — already per doctor + app-wide default; awaiting user decision whether a clinic layer is needed
- [ ] Full walkthrough: every role × module × organisation, desktop + mobile
- [ ] Email checks (blocked: user reconfigures domain in original workspace)
- Online payments: phase two (out of scope)

- [x] Step A: patient-assignment expiry aligned on 6 policies + portal lookup (16 Oct 2026)
- [x] Step B: identity resolver/trigger/conversion gate applied and negative writes verified through authenticated data API

## Current request — where organisations are set up (18 Oct 10:44 UTC)
- [x] Workspace Setup → Organisations now shows the "New organisation" button (was hidden when embedded); Org Profile moved below as "Platform letterhead and support contact" with an explanation that it is not an organisation and not the bill issuer.
- [x] Removed "Clinic + Lab" from New organisation: organisations.kind check refuses clinic_lab, so it always failed.
- [ ] DB fix (needs approval, one change): create_organisation should accept 'company' (distributor) and drop 'clinic_lab'; org_default_modules uses an old module list (no case_planning / aligner_tracking / aligner_manufacturing / storefront), so new orgs start with the wrong module switches — review in Modules tab after creating until fixed.

## Current request — clinic readiness gaps (23 Oct 08:45 UTC)
- [x] Insurance fees as bracket-suffixed rows in the same price list; pickers now load past 1,000 rows.
- [x] Practice reports (doctor/service/monthly, commission) scoped in the database; verified as admin with temporary data, removed after.
- [x] Guardian/witness identity rules enforced in signing; five refusal cases verified, nothing saved.
- [ ] Doctor-only and clinic-owner walks of Practice reports need a signed-in doctor/owner session.
- [ ] Positive guardian signing not run on real data (signed records cannot be deleted).
- [ ] The Esthetic Zone has no currency set.
- [x] Patient portal login: create from patient page, restricted; tested
