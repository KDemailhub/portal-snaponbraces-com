# Roadmap — notifications & pre-project history

Approved order (revised by user 2026-09-04):

1. [done] Shared link builder for every notification/alert target + build-time guard that fails when a link has no matching page.
2. [done] Notification template hygiene screen (moved up from #6):
   - a. Live search over key/title/body + filters (has active rule / cannot fire / never fired / fired recently); show last-fired date and fire count per row.
   - b. [reported] Completeness audit: Event Type dropdown vs events actually emitted; placeholders offered vs payload fields available.
3. [done] Absolute (site-prefixed) links in email action buttons.
4. [done] Notify the submitter in-app on their own submission; notify assigned staff.
5. [done] Project timeline join for pre-project case-request history + backfill project id on historical `case_request.submitted` events.

## Round 2 — approved 2026-09-05

6. [in progress] Module health report (report only): billing, operations, production, dispatch, inventory, vendor, rate cards, contribution ledger, financial ledger. Includes reconciliation drift, locked-invoice check, credit lots, claims, vendor orders, inventory, job stages, and all self-checks.
   - 6a. Exercise vendor + expenses with `ZZ TEST` records: vendor entity, outsourced lot, order must read `ready_to_send` (not `email_sent`), link an expense, confirm vendor performance picks it up, then delete and prove removal with counts.
7. [ ] Publish the full 74-file dropdown audit table, then one shared searchable select for every list over ~8 options / any live-data list. Add lint guard. Presentation only.
8. [ ] Magic link for patients + external doctors only. Server-side role gate; most-restrictive-wins (any staff/admin role => password required).
9. [ ] Visual hierarchy proposal (4 states, depth, collapsed state, message tone, clickable vs static) with 2-3 example screens before broad application. Existing tokens/components only.

## Round 2 — status
- [x] 6. Module health report + ZZ TEST vendor/expense lifecycle → docs/module-health-report.md
- [x] 7. Full 74-file dropdown audit table (published, no conversions yet)
- [ ] 7b. Shared SearchableSelect + lint guard + batch conversion (awaiting go-ahead)
- [ ] 8. Magic link, server-gated, patients/external doctors only (design confirmed)
- [ ] 9. Visual hierarchy proposal (propose before applying)
- [ ] BUG: tg_vendor_order_autoexpense writes expenses.updated_at (column missing) — blocks clearing vendor order cost
- [ ] BUG: expense fx_rate always 1.0 — INR spend booked as base USD 1:1
- [ ] Cleanup: 2 leftover test invoices, 3 leftover ZZ TEST entities from 15 Aug

## Round 3 — approved 2026-09-05 (re-ordered by user)
- [in progress] TURN A: access defect alone — soft-deleted entity must stop granting in can_access_patient and can_read_entity; report affected people first, parity snapshot before/after, true→false only.
- [ ] TURN B: "Add a person" flow (People tab): one dialog, live projects-visible count, edit/delete previews + refusals, deliberate inline record creation.
- [ ] Remove the 2 leftover test drafts (45,000 / 12,000) after confirming safe.
- [ ] Notification wiring pass (absolute email URLs, submitter confirmation, assigned-staff rule, pre-project timeline join + backfill, 28 retired names split dead/renamed/should-be-emitted).
- [ ] Visual hierarchy proposal + apply (after the person flow).
- [ ] Magic link — LAST, in the email-configured workspace only.

## Round 4 — approved 2026-09-08 (message + workspace order)

- [done] B1 (URGENT, first): direct-message thread identity — list and detail must read the same rows; failed read says "Couldn't load this conversation", never "No messages yet". 4 direct messages in 3 threads were unreachable.
- [in progress] B2: recipient picker closes on selection / click-away / focus to Subject or Message; then audit every other picker dialog for the same shape.
- [x] B3: failure-vs-empty fixes — lot financials, invoices, expenses, inventory, procedures, production jobs, clinical/aligner snapshot, projects dashboard, asset gallery now show a named "couldn't load" panel with retry instead of an empty list.
- [x] B3 final six re-checks: workflow board, patient portal, invoice screen, treatment plan options, care-pathway stage drawer, plan editor (a failed plan read no longer says "Plan not found" and navigates away).
- [x] C1: creation guardrail — "What are you setting up?" chooser on Workspace Setup + cross-type name-collision warning on organisation, inline record and records-screen creation.
- [x] C2: guided stepper, explicit object naming, before-save summary, parked-state choices, per-person access summary, reconciliation panel — all shipped (see items below).
- [ ] C3: write/read parity per role, PLUS the two attach-a-person paths — guarded (provision member) and unguarded (external user attached directly to a record) must apply the same zero-access rule.
- [ ] A5 cleanup (approved): cancel Shivani's parked invite, keep Lab record + her assignment, remove the empty Illusion Aligners organisation and its 2 Circles, keep the Vendor record for now.
- [ ] Direct-message email — SPEC ONLY here, build in the email-configured workspace: notify at send time, one email per message per recipient (not per thread), suppressed if already read before the send fires, subject + short preview only (never the body), respects suppression/unsubscribe tables.

### Round 4 additions (2026-09-08)
- [x] SESSION DIALOG ("Another session detected"): must not block opening a second session for testing, and must not sit over the page absorbing input. Behaviour-today report delivered 2026-09-08; no code change yet.
- [ ] A6 GUARD GAP (folded into C3): two paths attach a person to a record — guarded provisioning (refuses at 0 visible projects) and direct external-user attachment (no such check). Report both and apply one rule.
- Adjacent defect found while fixing B1, not user-reported: direct replies were split into separate conversations because the list keyed threads on subject + date.
- [done] C3 guard gap (Turn 1, 2026-09-08): three of four attaching paths already applied the zero-access rule; the unguarded one was the direct "create external user" server path, which also wrote name-only attachments. It now stores the record link and returns a warning; new "People who can see nothing" panel on Workspace Setup > People flags Dr. Kavita and Shivani. Parity unchanged: 918 cells / 110 granted / fp e6314760.

### Round 5 (2026-09-10) — telling an organisation and a record apart
- [x] Kind tag shared vocabulary (`src/lib/object-kind.ts`, `KindTag`, `RefChip kind` prop): Organisation / Clinic-Lab-Company-Doctor-Vendor / Person / Circle. Applied to the organisations list, an organisation's records list, the name-collision warning and the add-person dialog.
- [x] "Give this record a login" on every record row — reuses the guarded provisioning dialog with the record fixed, plus a live "N people with a login / nobody can sign in here yet" figure per record.
- [x] Look-alike names panel on Workspace Setup > Organisations — read-only list of every name used by more than one object, so duplicates are visible work.
- [ ] Re-parenting a record to a different organisation (the real "link the pair" action) — deliberately NOT done here: it moves `settings_entities.org_id`, which is access-bearing. Own turn, parity snapshot before/after.
- [x] C2 (partial): "Before you finish" plain-language summary in Add a person — who gets a login, under which record, how many projects that shows today, and what a Circle does not grant; primary button now says "Create this person".
- [x] C2 remainder: "Before you finish" summary now also on organisation creation and inline record creation; primary buttons name the object being created.
- [ ] Backend security-linter warnings (192, pre-existing).
- [ ] Email work (direct-message notifications, external recipients, magic-link delivery) — email-configured workspace only.

## Round 6 — close-out order (2026-09-11)

- [x] 1. Verified `access_parity_probe()` and `receipt_duplicate_selftest()` execute from a normal platform-admin session; authenticated grant exists live and anonymous execution remains denied.
- [x] 2. Investigated plan finalisation: inactive `notify_plan_finalized` is a deliberately retired dead-key duplicate and must remain off. Immediate finalisation uses the live direct notification path; the later all-procedures-complete event uses active `notify_plan_option_executed`. Templates exist and historical sends prove firing. Uncovered gap: a referring-doctor entity with a login is skipped by the login-less fallback but is not guaranteed to be included unless separately assigned to the project.
- [x] 2b. Closed linked-contact email inversion: doctor, clinic and lab records now resolve through exactly one route (active login profile email when present, record email otherwise). Historical `plan-approved` failures were old orphaned queue rows, not bad addresses. Live send remains required in the email-configured workspace.
- [x] 3. Session concurrency (built 2026-09-11): each device now keeps its own live record; two devices work at once. Notice is dismissible, unmounted when hidden, deferred while a save is in flight, and "Sign out other devices" now really revokes the other logins server-side. Sign-out drops this device's record; abandoned records expire in the database. Audit rows carry the acting device id. Parity unchanged: 2,247 cells / 435 granted.
- [x] 3b. Wiring gaps closed (2026-09-12): "Sign out other devices" now keeps THIS device's own record instead of deleting it and waiting for a heartbeat; the notice also reacts to a previously-idle device coming back (heartbeat update), not only to a brand-new one, and ignores already-expired rows.
- [ ] 4. Apeksha upload defect: report the seven-surface behavior matrix before fixing storage lookup, removal, clean retry, isolation, and clinician-safe errors.
- [ ] Documentation only: record draft combining and payer statements as designed-and-deferred in `docs/PRODUCTION-STATUS.md`; issued-invoice merging is forbidden.
- [x] Overpayments closed: `INV-2026-0025` and `INV-2026-0027` have active unapplied credit lots of 50.00 and 43.34 (93.34 total); no money action.

### Round 7 (2026-09-11) — email sending in this workspace
- [x] Sender domain info.inkd.snaponbraces.com verified and configured here; auth emails enabled; app-email templates + send helper already present. Live test send accepted and logged as sent.
- [ ] Now unblocked in this workspace: direct-message email notifications, magic-link delivery test, linked-contact recipient live send.

### Recorded after Round 6

- Per-role signed-in walk for 11 remaining roles (requires sign-in approvals).
- Database-level zero-access defence in depth.
- Backend security-warning triage, first-paint delay, and email-domain work in the configured workspace.

## Round 8 — Workspace Setup consolidation (approved direction 2026-09-12)

- [x] Turn 1: shared truthful access vocabulary and live role-permission summaries; state on-screen that record kind affects attachable records, not available roles. Baseline: 2,247 cells / 435 granted / fingerprint d5cbc3fd29f476b0ad016cb28cb20b31. Four focused tests and typecheck pass; build OK.
- [ ] Turn 2: consolidate every add-person entry point onto the guarded organisation-aware flow; remove the old path only after all callers are migrated.
- [ ] Turn 3: person access page led by `user_visible_project_count`, with distinct zero-access reasons, the plain-language model sentence, and all five access layers.
- [ ] Turn 4: organisation-centred Workspace Setup cards and exact unfinished-item links; reuse `user_visible_project_count` and keep Advanced destinations searchable and within two clicks.
- [ ] Turn 5: permission entry points, route/reachability audit, role walks, tests, and identical before/after access-parity snapshot.
- Constraint: never derive or filter global roles from clinic/lab/company/doctor record kind.
- Constraint: no schema change, no new access rule, and no email work in this workspace.

## Round 7 — workspace setup usability (2026-09-13)

- [x] Turn 1: one shared role vocabulary + live "this role can…" summary in every role selector; record-kind sentence shown everywhere. Roles are never derived from record kind.
- [x] Turn 2: single add-person path. The old unguarded `CreateUserDialog` is deleted; `ProvisionMemberDialog` (guarded, zero-access aware) is the only creation flow. `/team` now sends the admin to pick the organisation first. `ROLE_COLORS` moved into `src/lib/role-vocabulary.ts`.
- [x] Turn 3: person page `/people/$userId` — leads with `user_visible_project_count`, distinguishes "no record or Circle attached" from "attached record/Circle has no projects yet", carries the required plain-language model sentence, and links roles, org roles, records, Circles and permission exceptions. Every people list (organisation People tab, all-people list, zero-access panel) links to it.
- [x] Turn 4: organisation cards show owner state, people count, how many see 0 projects and a single "next step" button, all from `org_people_overview` / `user_visible_project_count` — no new definition. A failed read says so instead of showing "no organisations".
- [x] Turn 5: Workspace Setup reduced to Organisations / People / Advanced. Advanced destinations (roles & permissions, records catalogue, identity links, permissions matrix, Circles) are one click from the tab and searchable in the command palette. Embedded pages hide their duplicate headers; `/organisations`, `/team`, `/settings`, `/admin/roles`, `/admin/identity`, `/admin/permissions-matrix` all still work standalone. Removed now-dead `SetupStepper` and `WhatAreYouSettingUp` (replaced by per-organisation next-step strips).
- Verification: typecheck clean, build OK, 70/70 tests, guards unchanged (237 uncapped vs baseline 240; 76 soft-delete vs 78; 15 unconverted selects; zero schema drift). Live parity 2,247 cells / 435 granted — identical to Turn 1.
- Pre-existing, not introduced here: `lint-project-surfaces` reports 1 direct mutation in `src/pages/PatientDetail.tsx`.

## Round 7 — session lock replacement (approved 2026-09-13, Option A)

- [x] Remark siblings: UserDashboard and ActionCenterPanel now add remarks through the shared service (`addPlanRemark`), so remark + chat copy + notification happen wherever a remark is typed. Orphan count reported: 1 of 11.
- [in progress] ITEM 2 (the substitute control, FIRST): device stamp on sensitive history. `audit_logs.device_session_id` already exists (2026-09-11) and client-side `logAction` already fills it; the gap is the 17 database functions that write audit rows themselves (org role, assignment, member removal, module toggle, organisation update/retire, money-document retire, lot status bulk change, impersonation start/end/log, state change). Awaiting confirmation of scope before changing their signatures.
- [ ] ITEM 1: device count on the person page, using the SAME definition as the notice (one shared helper over `active_sessions`, no second query).
- [ ] ITEM 3: a person's own device list with per-device sign-out.
- [x] ITEM 1 / ITEM 3 / device stamp: shipped (device travels with every request; person page device count; own-device sign-out).
- [x] Apeksha's upload defect + sweep: nine further upload surfaces now snapshot the picked file immediately and fail per file with a clinician-readable message and retry/remove.
- [x] 14 failure-as-empty fixes (money and clinical first): ClinicalNotes, PatientLedger, ReceiptsList, ProcedureExecutionInline, ClinicalWorkflowPanel, ConsentForms, EstimatesList, PatientJourneyTimeline, SubmittedCases, DoctorDashboard, BookingRequestsPanel, AuditLogs, CRMHub linked records, PatientDetail appointments. Each shows a named, retryable failure instead of an empty list or a zero.
- [ ] 11 unwalked roles (signed-in walk of each role's landing page and primary journey) — next.

## Phase 1 — role walk (complete)
All 11 non-admin roles walked signed in across 25 screens at 1280px and 390px.
No crashes, 404s, blank screens, phone overflow or reproducible console errors.
Full table: docs/role-walk-phase1.md.
Open question for the owner: doctor/clinic may open Billing + Receipts but not
Estimates + Expenses — looks intentional, confirm before any change.

## Shop follow-up (2026-09-14)
- [x] "My orders" register at `/my-orders`: read-only list of estimates raised for the signed-in shopper, each opening its own approve/decline page. No new access rule — the existing invoice read policy already recognises the named person. Verified signed in as the clinic user (EST-2026-0012 listed, no console errors).
- [ ] External browse-by-link shop (named recipient, PIN, expiry).

## External shop link (2026-09-14)
- shop_links table (hashed token, optional PIN, mandatory expiry, capped baskets, revocable) + storefront.manage permission (accounts, sales, receptionist, coordinator).
- Public /shop/$token page: browse, basket, send -> SENT estimate (EST-2026-0013 verified anonymously end to end).
- One price authority: shop-pricing.server.ts now used by both the signed-in Shop and the link.
- Verified: withdrawn link refuses; uses counted on basket, not browse.

## Reset request → export first, then selective cleanup (2026-09-14, approved)
- [x] Verified live: Apeksha DOES have a login (apeksha9@hotmail.com, clinic) attached to her doctor record via entity_users + a doctor assignment; evaluating can_access_patient row by row she reaches all four of her projects (Rhea + Kritisha also reachable by Inkd Admin). The earlier "reachable by nobody" claim was wrong.
- [x] Spreadsheet export: CSV per dataset + combined workbook.xlsx + README (file, row count, date, loadable flag) — src/lib/spreadsheet-export.ts, src/components/admin/SpreadsheetExportCard.tsx, wired into /admin/exports above the storage backup card.
- [ ] Bulk loader for the round-trippable sheets (catalogue, presets, inventory, fee schedules, records, projects, people+roles+attachments). Money/clinical stays export-only.
- [ ] Selective cleanup: print exact go/stay counts, soft-delete where supported, keep real invoices. NOTHING deleted until the owner confirms counts.
- [ ] Then: make the four Apeksha projects reachable by more than one person (options: attach her record to a second login, assignment, or Circle).

## Unified link settings (2026-09-14, Turn 1 done)
- One "Sharing & links" panel lists Companion+Journey (one shared token), Phase and Plan rows; tick several to apply one PIN/expiry/revoke across them; each keeps its own token.
- Admin branch added to set_patient_portal_pin, issue_capture_token, unbilled_procedures_register, unquoted_plan_options_register (migration 0002) — fixes the "forbidden" PIN toast.
- Rail "Open journey" now uses the project's share token; phase/plan rows copy /phase/<token> and /report/<token>.
- Verified signed in: companion PIN set as admin (both /p/ and /journey/ then prompt), expiry applied to 2 ticked rows only (then reverted), copies correct. Parity unchanged: 5008556f03a305ca311f4b526e8317e3 / 7d2e6c082cbe364a9905c1cf86763c64.
- [x] Bulk loader (Turn 2): src/lib/bulk-load.ts + src/components/admin/BulkLoadCard.tsx on /admin/exports. 24 loadable sheets in dependency order; dry run shows create/update/skip with reasons; blank cells never overwrite; unknown columns reported and ignored; new profiles rows refused (invite required); writes go through the signed-in client so RLS/roles apply; audit entry per run. Verified live: 1 updated, 1 created, 1 bad id skipped; test row removed afterwards.
- [x] Selective cleanup (Turn 3, done 2026-09-15): removed 7 of 8 test projects and their children, 2 test estimates, 3 test messages, 9 test tasks, 1 test consent, 1 test assignment, 1 test case request, 2 ZZ TEST organisations, 3 ZZ TEST entity records, 5 ZZ TEST/probe circles, 12 of 14 *.inkd-test.local logins.
  - KEPT by financial immutability: patient 98dd57db (Test Patient Four) + logins test.owner@ / test.accounts@ — they hold issued CN-2026-0003 and paid TEST-INV-PAID, which invoices_guard_credit_notes refuses to delete OR unlink. Both logins stripped of user_roles, entity_users and circle_members, so they grant nothing.
  - Test Patient Four ownership moved to Inkd Admin (23254bc5) so the test doctor login could go.
  - Live after: 28 projects (1 test), 9 logins (2 inert test), 3 organisations, 16 records, 16 circles, 106 invoices, 86 receipts, 3 expenses, 940 presets, 8 inventory items.
  - Parity: pre_test_cleanup_2026_09_15 vs post2_test_cleanup_2026_09_15 — the ONLY moved cells are the two inert test logins losing rights (46) and Inkd Admin gaining the reassigned test project (1). No real person's cell moved.
- [x] Leftovers resolved (Turn 4, 2026-09-15):
  - Removed Liam Hayes (DEMO-P04) and its 3 unlocked invoices; 27 projects / 103 invoices remain.
  - Archived John Does as a billing-history shell: all clinical/plan content deleted, identity FKs cleared, patient renamed to "Archived billing shell — John Does (do not use)". The 4 locked invoices (CN-2026-0001, CN-2026-0002, INV-2026-0025, INV-2026-0027) and 14 receipts stay untouched; the credit-note immutability guard prevents unlinking them, so the phase/plan/appointment shells remain.
  - Sample and Anisa Omary kept as requested.
  - Parity pre/post strip: permission snapshot identical (675 rows / 145 grants / 91a5aaa3c02b6a9e9c903b78ae8f8232); project snapshot identical (243 rows / 44 grants / ff4949c2776ab5fbda501091b6f6533e) because no real user's access changed.

## Published app update reliability (approved 2026-09-15)
- [x] Check for a waiting version at launch, foreground/resume, reconnect and every five minutes; keep user-controlled reload and all existing offline safeguards.
- [x] Verification: typecheck clean, 10 offline-cache tests pass, automatic build OK. Both the Lovable URL and custom domain currently return the same deployment with `no-cache` on the page and worker; preview-only changes still require Update in the Publish dialog.

## Direct messages — reply by link, typed addresses, longer file links (done 15/09/2026)
- [done] File links in message emails now last 30 days (was 7); email wording updated.
- [done] Every message email carries a private "Reply to this message" link (30 days, one thread + one address only, capped at 20 replies, revocable). Public page at /mr/$token; no inbound mail address exists, so strangers cannot start threads.
- [done] Emailed replies land in the same thread, keep the outside person's name (external_sender_email), and fan out by email to the rest of the thread.
- [done] Admins may type a new email address in the recipient picker; the address is saved as a reusable Contact record. Non-admins still pick existing people/records only.
- [verified] Browser: reply page loaded the correct single thread, submitted a reply with no console errors, reply appeared on reload; test rows removed. Typecheck, 80 tests, build all pass.

## Shop link visibility (done)
- Shop + My orders added to the command palette quick-nav (route-access filtered).
- Admin Share-Link Audit: new "Shop price-list links" card (recipient, note, opens, expiry, PIN, status, Withdraw); failed reads never look empty.
- Project sharing panel (ShareSettingsDialog): "Shop price list" row opening ShareShopLinkDialog; visible to admins / storefront managers only.
- Verified signed-in in the browser: audit card lists a real link, quick-nav shows Shop, panel row opens the share dialog. No console errors.

## Access, roles and permissions — grid as the authority (approved 2026-09-15)
- [x] Layer 1: every desktop/mobile menu destination now uses the same page-access resolver; inaccessible sub-sections are hidden instead of showing dead ends. Clinic proof: Billing shows Invoices + Receipts, not Expenses; route tests 6/6, gate lint 43/43, build OK, no browser console errors.
- [x] Layer 2: today's page access copied into the permissions grid as one "open this page" switch per page (43 pages, 234 role switches, fingerprint 25c4a2829dba52efec15e39b76130e81 — identical to the old fixed lists, cell for cell). Pages, menus, quick-find, activity rows and notification links now all read those switches (`useRouteAccess`); the old role lists remain only as the loading fallback and build-time guard. Proof: clinic user walked signed in — Invoices/Receipts/Shop/Dashboard open, Expenses/Finance/CRM/Production refused, Expenses hidden in the menu; switching Expenses on made the page open AND the menu link appear, switching it off restored the exact fingerprint. Access snapshot unchanged apart from a project created by a user mid-turn. Tests 83/83, gate lint 43/43, build OK, no console errors.
- [x] Layer 3: three new grid switches — "Create and manage share links" (sharing.manage, seeded to coordinator + doctor only; a deliberate tightening, previously any project viewer could open link settings), "Download files" (assets.download, seeded to every role that already had download_own in the file policy, so nothing changed), and tools access (tools.view, already seeded to 12 roles) now applied. Share-link entry points on the project page and plan editor are hidden when the switch is off, and the link settings dialog itself refuses as defence in depth; `useAssetPolicy` folds the grid into the file policy (no download rights claimed while loading); Tools and the tool viewer refuse without the switch. Proof: clinic user walked signed in — project page opens, no share controls; switching sharing.manage on made "Link settings" appear, switching it off hid it again; Tools opens (clinic holds tools.view). Parity: project cells identical (46/252); permission diff is exactly the two new modules (9 assets.download, 9 sharing.manage), nothing else moved. Typecheck clean, tests 83/83, gate lint 43/43, build OK, no console errors.
- [x] Layer 4: custom roles are real and assignable. A person keeps their base role (database row-level security is written against those names, so the data they can reach stays capped there) and may additionally hold ONE custom job role; when they do, that custom role's grid switches REPLACE the base role's switches everywhere — SQL `has_permission` and client `usePermissions` resolve the same way. New table `user_custom_roles` (admin-managed, self-readable), assigned on the person's page via "Change job role" with a before-save preview (pages that would open + modules/actions) and a critical audit entry. Proof: reversible probe built a custom role from clinic +/billing/expenses -/billing, assigned it, and `has_permission` flipped exactly those two pages while untouched pages (receipts) stayed granted; the person page and dialog rendered the assigned role and its resulting access signed in; probe deleted and access restored. Parity identical before/after (permission d862b93b41f625a79ec1bb8c39dbcd06 299/1080, project b918024d02ed1236b67c033dfe83800c 46/252). Typecheck clean, tests 83/83, gate lint 43/43.
- [x] Layer 5: the add-person screen now separates "what they do" from "where they belong". Step 2 is What they do — base role, organisation role (still capped by the database), plus an optional job role (platform admins only, since the job-role table is admin-managed) — and shows live, before-save, how many pages the person could open and which areas/actions they get, resolved from the job role when one is chosen and the base role otherwise (same rule as SQL). Step 3 is Where they belong (clinic/lab/company/doctor/vendor record), unchanged in behaviour; the zero-project guard, the park path and the record-creation second click all stay as they were. The job role is saved after the login exists and never widens the records they can reach. Proof signed in as admin: dialog rendered the new sections, preview read "open 16 pages" for base role user; a temporary job role limited to two pages was offered in the picker and the preview switched to "open 2 pages"; probe deleted, parity identical (permission d862b93b41f625a79ec1bb8c39dbcd06 299/1080, project b918024d02ed1236b67c033dfe83800c 46/252). Also fixed a stray hydration warning in the job-role dialog. Typecheck clean, tests 83/83, no console errors.
- [~] Layer 6 (in progress): signed-in desktop + phone walk of every page each role may open, using a test-only login whose role was switched role-by-role and cleared afterwards. Walked so far: clinic (12 pages), general user (11), lab (12), doctor (14), coordinator (25) — desktop 1280 and phone 390, 138 page loads, no crashes, no blank pages, no runtime errors. Parity identical after (permission d862b93b41f625a79ec1bb8c39dbcd06 299/1080, project b918024d02ed1236b67c033dfe83800c 46/252).
  - Remaining roles to walk: accounts, sales, receptionist, dispatch, production, designer, customer_agent.
  - DEFECT A (found, not yet fixed): Files page for a doctor lists 171 files as "Unknown (Project)" whose preview links all fail with 400 — the file list read is wider than the storage access the same person actually has. Fix as one access change: scope the list to the same predicate that signs the file.
  - [x] DEFECT B fixed (16/09/2026): the refusal came from the per-role access-level map on those two page gates — coordinator was allowed in but had no level listed, and an unlisted role was treated as "no access". Coordinator is now listed on Files and the Kanban board, and an unlisted-but-allowed role falls back to view-only instead of a false refusal (a guard sweep showed those were the only two gaps). No permission grant changed. Proof: signed in as the test-only login with the coordinator role, Files and the Kanban board both opened and rendered (columns, tabs, counts) with no console errors; the role was cleared afterwards. Route-gate lint 43/43, typecheck clean, tests 83/83.

## Direct-message contact and email defect (2026-09-15)
- [x] Fixed typed-address contact creation: the privileged insert erased the signed-in administrator identity, so the organisation safety rule rejected it. Creation now stays on the signed-in administrator connection; no policy or access rule was widened. Browser proof created a reusable Contact with the correct organisation and no crash; test contact removed.
- [x] Apeksha delivery diagnosis: the two direct-message attempts on 15/09 reached `new-message` sending but were refused with `no_matching_sender` before the sender domain was configured. Apeksha is not suppressed; three earlier app emails were accepted. `info.inkd.snaponbraces.com` is now verified and enabled.
- [x] Post-configuration proof: sent one clearly labelled direct message to Apeksha at 14:39 UTC; the app logged `new-message` as sent and the delivery service accepted it from `info.inkd.snaponbraces.com`. Browser showed “Message sent”; no console/runtime/build errors.
- [ ] Resume Access Layer 2 in the next turn; keep it separate from this repair.

- [x] Layer 6 defect A: Files page now lists only files the viewer can actually open (project-linked files scoped by the same predicate that signs them; project-less files only for their uploader; case-request attachments scoped to reachable projects or own submissions). Verified as doctor (0 broken previews, no console errors) and admin (585 files unchanged). Parity identical: permission d862b93b41f625a79ec1bb8c39dbcd06 299/1080, project b918024d02ed1236b67c033dfe83800c 46/252.
- [ ] Layer 6 remaining role walks: accounts, sales, receptionist, dispatch, production, designer, customer_agent.
- [x] Layer 6 role walks complete: accounts (23 pages), sales (15), receptionist (16), dispatch (7), production (9), designer (6), customer_agent (14) — desktop 1280 and phone 390, every opened/denied page matching the saved grid cell for cell, no crashes, no blank pages, no runtime errors. Dispatch has no Home page grant (inherited from the old fixed lists) — flagged for a product decision, not changed. Parity identical: permission d862b93b41f625a79ec1bb8c39dbcd06 299/1080, project b918024d02ed1236b67c033dfe83800c 46/252.

- [x] Layer 6 sign-off (16/09/2026): Home page switched on for the dispatch, designer and production job roles so every role lands somewhere (previously inherited from the old fixed lists). Proof: signed in as the test-only login with the dispatch role, Home rendered with its counters and Dispatch opened as before, no console errors; role cleared afterwards. Parity identical before and after (permission d862b93b41f625a79ec1bb8c39dbcd06 299/1080, project b918024d02ed1236b67c033dfe83800c 46/252). Typecheck clean, tests 83/83.

## Make the access layer visible (approved 2026-09-16)
- [x] 1. `access_edges()` — one read-only source for (project, person, route), proved equal to `can_access_patient` by self-test.
- [x] 2. Coverage map on records + link-integrity register on the health page.
- [x] 3. "Who can see this?" panel on the project page.
- [x] 4. Route breakdown ("35 — 20 via clinic record, 15 via Circle") on the person page.
- [~] 5. Previews: Circle-member add now previews (circle_member_grant_preview); assignment editor already previewed; org-role change still to do.
- [ ] 6. Creation-time warning when a project would be reachable by nobody (write path, own turn).
- [x] 7. Manual: creating people, roles, permissions, organisations, records, Circles, non-logged-in users (share links), end to end.
- [ ] Queued from the earlier approved plan: full export, selective cleanup (3 empty duplicate circles), preset role bundles, fix the 6 admin-only projects.
