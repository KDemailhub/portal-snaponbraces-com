> **Superseded (Oct 2026):** the live site is https://portal.snaponbraces.com and all email sends from the verified domain info.portal.snaponbraces.com. Older domain names below are historical only.

# Production Status — Snapon Braces Clinical OS

Last updated: 2026-08-13 (UTC). Written for future maintainers. Everything below was
verified against **live SQL**, not against migration files.

---

## 1. What was fixed in this hardening sequence, and how it was verified

| # | Fix | Verification |
|---|-----|--------------|
| 1 | **Access parity harness** — `public.access_parity_snapshots` + `access_parity_take(label)` records one row per (user × project) and (user × permission cell) with the resolved answer, plus a checksum. | Baseline `baseline_step3`: 352 project cells / 48 granted, 1152 permission cells / 218 granted. |
| 2 | **Over-broad global `user` role** — removed `clinical.view` and `invoicing.view`; kept `assets.view`, `communications.view`, `communications.create`, `tools.view`. | Live SQL: `user` role holds exactly 4 grants; neither clinical nor invoicing appears. |
| 3 | **NULL-is-not-false defect** — a person with *no* `user_roles` row was silently treated as `'user'` by `has_permission` and `get_asset_access_policy`. Now denied / view-own-only. | Snapshot diff: exactly 18 permission cells removed, all belonging to the 3 role-less accounts (`emmanuel.sezarius@`, `pandental.admin@`, `pandental@` — all `@dummy.local`). Zero change for the 13 roled users. Project access unchanged 48/352. |
| 4 | **Per-org module enablement** — `public.org_modules` + `org_module_enabled()` resolver. A disabled module denies *before* permissions are consulted; navigation, route guards and `has_permission` all read the same resolver, so URL access is blocked too. | `pre_step4`/`post_step4`: zero changed cells. Gate probe: disabling `production` removed 15 permission cells and left project access at 48. |
| 5 | **Default-org leakage** — the resolver resolved the *default* org when the caller's org was unknown. Now resolves the caller's own membership via `user_org_ids(_user)`. | Parity pair: zero change. |
| 6 | **New orgs inherited everything** — org creation now *writes explicit rows* via `trg_seed_org_modules`, with conservative sets (clinic 10 modules, lab 13). | Verified by creating and inspecting a throwaway org. |
| 7 | **Organisation screen (read-only)** — `/organisations`, `/organisations/:id` with Profile / People / Access / Finance / Modules / Activity. People shows real project counts computed through `can_access_patient`; Access flags assignments that resolve to nothing. Platform-admin only. | `pre_step5`/`post_step5` zero change; pages are SELECT-only; non-admin is refused by the `admin only` guard inside each overview function. |
| 8 | **Atomic provisioning** — `provision_invite` + `provision_commit` do profile + role + assignment + membership + invite completion in one transaction, and **refuse to complete with zero effective project access**. | Live: `proof.tester@inkd-test.local` provisioned with a genuine Esthetic Zone assignment → 4 visible projects, confirmed independently via `can_access_patient` and by signing in as that user. Zero-access attempt refused with no orphan auth user. Idempotent on repeat email. Test person fully removed; parity byte-identical afterwards. |
| 9 | **`entity_users` FK defect** — `provision_commit` inserted `organisations.id` into `entity_users.entity_id`, which references `settings_entities`. Every future provisioning would have failed. | Fixed to resolve a real directory entity; proven by the successful live provisioning above. |
| 10 | **`resolve_entity_id` used `min(uuid)`** — unsupported in Postgres, so it threw on every write where a name was present. It was wired to **four** triggers (`patients`, `case_requests`, `appointments`, `user_assignments`). | Replaced with `count(*)` + `ORDER BY se.id LIMIT 1`. Writes verified on all four tables. Defect lived ~4 hours; no real user writes lost. Regression guards added: `public.identity_writes_selftest()` and a static test that fails on `min()`/`max()` over UUIDs in migrations. |
| 11 | **Appointment timezone corruption** — write paths used `.toISOString()`, converting practice-local wall clock to UTC for timezone-*less* `date`/`time` columns. | Fixed via `src/lib/appointment-time.ts` + `practice-tz.server.ts` across 3 server paths and 1 SQL path. One proven shifted row (`c4d2b80c…`) corrected 05:30 → 11:00, `end_time` recomputed to 11:30. |
| 12 | **`appointments.end_time` was NULL** | Trigger `trg_appointments_sync_end_time` derives it from duration; 8 existing rows backfilled. |
| 13 | **Inconsistent appointment status vocabulary** | Single source of truth `src/lib/appointment-status.ts`; 4 subset filters fixed (e.g. TodayStrip now includes `pending_confirmation`). |
| 14 | **Silent write** in `AppointmentCalendar.tsx` `updateStatus()` had no error check | Error check added and surfaced to the user. |
| 15 | **Week grid could hide appointments** outside its hardcoded hour range | `WeekTimeGrid.tsx` now derives its hour range from the data. |
| 16 | **`entity_users` was empty**, so the People tab and org gating had nothing to read | Backfilled 11 memberships, one per `user_assignments` row, derived from `assignment_entity_id`. Every row logged to `identity_backfill_log` (`source_table='entity_users'`, 11 rows) so the backfill is fully reversible. Parity `pre_backfill_eu` → `post_backfill_eu`: **0 changed cells** of 1152 permission and 352 project — memberships grant nothing until an `_org` is passed, exactly as designed. |
| 18 | **Five non-navigating chip types** — findings, remarks, plan options, work orders and production jobs had chips built from their own id, so clicks either 404'd or landed on a page that ignored them (`treatment_option` pointed at `/plan/<optionId>`, which is not a plan id at all). Each now resolves its parent from the database via `src/lib/relational-resolve.ts` and deep-links with a focus param; the preview drawer also gained the two missing panels (finding, plan option) that previously rendered "Not found". | Live SQL: all 19 findings, 7 plan options, 6 remarks, 17 jobs and 26 work orders resolve a parent, so no chip falls back. Typecheck clean. |
| 17 | **Restore could destroy data** — replace mode deleted everything, then inserted in batches with no rollback | See section 2. |

### Membership roles written by the backfill (item 16)

The promotion rule was: `admin` global role **or** sole user attached to the entity ⇒ `owner`.
Each of the 11 entities has exactly one attached user, so all 11 resolved to `owner`
deterministically — no guessing was involved, but **review this list** if you intended
`owner` to be scarcer:

Pan Dental Surgery (lab, 10 projects), Mr. Kartik D (6), The Esthetic Zone (4),
Dr. Apeksha Anand (3), Elite Dental Clinic (1), Empire Dental Clinic (1), Hasnein Rashid (1),
Anand rana (0), Dharmendrasinh Rana (0), Dr. Kavita Kumar (0), Whitestone Dental (0).

The last four are the known **dead assignments**: they resolve to a real entity but that
entity has no projects, so they legitimately show 0 with that reason on the Access tab.

---

## 2. Backup and restore — current guarantees

Implemented in `public.restore_transactional`, `public.backup_manifest`,
`public.restore_table_order`, `public.restore_blocked_for_replace`,
`public.restore_schema_version`, wired through `src/lib/backup-restore.functions.ts`
and `src/pages/AdminExports.tsx`.

1. **Single transaction.** The whole restore — every table, including replace-mode
   deletes — happens inside one PL/pgSQL function body. Any failure rolls everything back.
2. **Documented FK order.** `restore_table_order()` lists 63 tables, parents first
   (config → directory → `patients` → phases/plans → clinical → financial → derived).
   Restore always walks that order regardless of payload order.
3. **Manifest.** Export embeds `generated_at`, `schema_version` (a fingerprint over every
   restorable table's columns and types), `format_version: 2.0`, and per-table row count
   and checksum.
4. **Version gate.** Restore **refuses** when the manifest's `schema_version` is missing
   or differs from the live database, rather than importing a stale export against a
   changed schema.
5. **Dry run.** Default. Reports per table: rows in payload, rows currently present, and
   how many would be inserted, updated and deleted. Writes nothing.
6. **Protected tables.** Replace is refused on `profiles`, `user_roles`, `entity_users`,
   `audit_logs`, `edit_history`, `assets`, `organisations`, `org_modules`.

Verified live (probe run inside an aborted transaction so nothing was written):
stale version refused; missing version refused; non-restorable table refused;
dry run reported `tasks: insert 0 / update 48 / delete 0` and wrote nothing;
a replace-mode restore whose second row was invalid rolled back completely —
`tasks` count was 48 before and 48 after.

> **Storage files are NOT backed up or restored.** Only database rows are covered.
> Asset binaries in the storage bucket must be mirrored separately.

---

## 3. Outstanding items — re-derived from live SQL, 19 Aug 2026

> This section was stale. It previously listed plan→estimate, procedure→invoice and the
> soft-delete convention as open; all three were built and verified in later turns, and
> anything read off the old list was misleading. Rewritten from live queries, not memory.
> The measured numbers behind it are in `docs/migration-baseline.md`.

**Closed since the old list was written:** procedure → invoice bridge (`bill_procedures`
plus the unbilled register), plan → estimate carry-over (`estimate_from_plan_option` plus
the unquoted register), the soft-delete convention (`docs/soft-delete-convention.md`, a
`lint-soft-delete` guard, 36 query sites fixed), settled-invoice locking (0 of 67 paid
invoices unlocked), and managed email delivery.

**Genuinely open, ranked by real-world impact:**

1. **Storage objects are not backed up.** Only database rows are covered. A bucket loss
   destroys scans, photos and signed PDFs with no recovery path. Highest remaining risk.
2. **59 notification templates have no active reaction rule for their event type.** They
   exist and look wired; they cannot fire. (The old figure of 31 was measured against a
   different join and is not comparable.) `active_reactions_without_template` is now **0**,
   so the reverse orphan class is closed.
3. **35 dead-lettered emails.** Permanently failed and not retried automatically. Anything
   that still matters must be re-triggered by hand.
4. **6 unattributed procedure records.** No credited clinician. Hard blocker on activating
   any rate card — see section 5.
5. **Offline capability is a read-only Tier C slice — built and verified.** The service
   worker caches the app shell (never API/auth/share routes); four allow-listed snapshot
   kinds (inbox, projects-list, appointments-week, project-detail) are persisted per user
   with an access-fingerprint wipe on any role/assignment/Circle change; a tri-state
   connection sensor (online/degraded/offline) driven by the service worker gates all
   submit buttons (8s soft / 25s hard timeout); and a sign-in warm-up prefetches the
   allow-listed surfaces plus today's and tomorrow's scheduled patients. NO writes are
   possible offline until Tier A. Spec and eight binding corrections: `docs/local-first.md`.
6. **PGMQ `search_path` hardening is fragile.** Re-provisioning the email domain silently
   re-created the four queue helpers without `search_path`. Detected and re-applied on
   19 Aug. Re-check after every email provisioning.
7. **One possibly-shifted appointment on 16 May.** Not provable either way from the data;
   confirm with the patient before relying on it.
8. **Test world data** — test logins and projects are intentionally retained for internal
   testing. They must be removed before onboarding a second real clinic.

---

## 4. The verification rules that made this work

- **Verify against live SQL, never against migration files.** A migration file says what
  was intended; only the database says what is true.
- **One change per turn.** Every defect above was found because the change set was small
  enough that a diff meant something.
- **Parity snapshot before and after anything touching access.** Take a snapshot, apply,
  take another, diff row by row. "Nothing changed" is a result you must prove, not assume.
- **NULL is not false in permission logic.** A missing role, a missing membership, a
  missing module row — each must be an explicit decision. Item 3 above was exactly this
  mistake, and it silently granted access for months.
- **A defect is invisible until something writes.** The `entity_users` FK bug and the
  `resolve_entity_id` bug both typechecked, deployed and looked fine. Exercise the write path.

---

## 5. Hard sequencing rule — do not violate

> **Procedure attribution must be resolved before any rate card / fee schedule is activated.**

There are currently 6 procedure records with no attributed clinician. If a rate card is
switched on while those exist, the fallback path credits them to a single admin account —
so one admin gets credited for all clinical work, and the resulting contribution and
payout figures will be wrong in a way that is expensive to unwind after the fact. Fix
attribution first, verify zero unattributed rows in live SQL, then activate pricing.

---

## 6. Honest readiness assessment

**Production-ready for controlled internal use; ready for a second clinic once the
remaining operational items are closed.** The catastrophic-risk items are closed:
permissions deny by default, module gating cannot be bypassed by URL, provisioning is
atomic and refuses to create a person who can see nothing, restore can no longer destroy
a table, and email delivery is now managed and verified.

What still blocks "at scale" is operational, not architectural. Re-derived 19 Aug 2026:
financial re-keying and soft-delete semantics are now closed; storage still has no backup,
59 templates are dormant, 35 emails are dead-lettered, and 6 procedures are unattributed.
None of those lose the database — but the first loses images permanently and the last makes
every contribution figure wrong the moment a rate card is switched on. Close items 1 and 4
from section 3 before onboarding a second clinic, and treat item 6 as a standing check.

## Email delivery — CLOSED (18 Aug 2026)

- **Managed queue provisioned.** `pg_cron` job `email-queue-every-minute` calls
  `POST /lovable/email/queue/process` with the shared `x-task-key` header.
- **Queue helpers hardened.** `enqueue_email`, `delete_email`, `read_email_batch`, and
  `move_to_dlq` were recreated with explicit `search_path = public, pgmq, extensions`.
- **Orphaned backlog cleared.** 50 `email_send_log` rows stuck in `pending` since May
  were marked `failed` with reason `Orphaned: no matching queue message at drain start`.
- **End-to-end proof.** A test message with id `52f7d687-5758-42f7-ac27-30affb5113f1`
  was enqueued and processed by the **published** endpoint at
  `https://inkd.snaponbraces.com/lovable/email/queue/process`; it reached `sent` status
  in `email_send_log`. The cron job is active and the queue is empty between cycles.

## Release checklist — external API surface

**MCP server changes require a publish to reach external callers.** The live MCP endpoint
is served from the published deployment (`https://inkd.snaponbraces.com/mcp`), not from
preview. After any fix to MCP tools, routes, or server handlers, you must publish before an
external integration sees the new behaviour. Verify from outside with a real OAuth token
minted against the published URL, not with a preview-dev token.

## Double-submit & stale-transition guards (current pass)

- `src/lib/submit-guard.ts` — synchronous ref guard + `stage` reporter.
- `src/components/ui/submit-button.tsx` — shared `SubmitButton`: instant disable,
  spinner, present-tense label ("Record Payment" → "Recording…"), pressed styling,
  `pointer-events: none` while in flight.
- `src/lib/guarded-transition.ts` — source-state choke point. Every status write
  asserts the expected `from` state, so repeated/stale writes match zero rows and
  the caller shows "changed by someone else — refresh".

Wired: receipts, credit notes, inventory item + stock movement, treatment_plans
(kanban drag, approve/reject, publish/unpublish), case_requests, production_jobs
stage moves (also stops the duplicate `production_stages` row), appointments,
aligner_treatments (pause/resume/cancel).

### Item 1 rollout completed (2026-08-15)

Now on `SubmitButton` + `useSubmitGuard`: provisioning dialog, consent generate
(draft + print, with stage labels), appointment create / check-in confirm /
confirm-reject / change request, case submission (save, submit, transitions,
convert, archive) and the submitted-cases list (row-scoped locking so different
rows stay independent), global chat send and plan-scoped messages, estimate save
and save-and-share, plan save/publish, shipment dispatch + mark delivered,
outsource, bulk patient import, inventory item/stock/BOM/import.

Not converted, with reason:
- Navigation, filter, view-mode and dialog-opening buttons — non-mutating.
- Vendor-order send and quick-capture upload — those paths already own their own
  in-flight state and upload progress UI; converting them would replace richer
  feedback with a generic spinner. Both remain covered by DB duplicate windows.

### Client credit ledger UI

`src/components/organisations/CreditLedgerPanel.tsx`, rendered at
Organisations → Finance. Read-only list of `credit_lots` (amount, remaining,
provenance, expiry, void state) with live-lot count and total credit held, plus
the void action via `void_credit_lot` — which never touches a receipt and keeps
the original lot for audit. Credit is refundable to credit only, never cash.

## Item 0 — invoice money-health reporting (2026-08-14)

- `invoice_reconciliation_report()` now excludes deliberate overpayment from drift and
  returns an `overpaid` column. It recognises BOTH live representations of surplus:
  a negative `balance_due` (e.g. INV-2026-0025, −50.00) and a `balance_due` floored at
  0.00 (e.g. INV-2026-0027). Adding surplus back only in the floored case avoids
  double counting.
- New `invoice_overpayment_report()` lists every invoice holding surplus.
- Both are `SECURITY DEFINER` with an in-function `has_role(auth.uid(),'admin') IS TRUE`
  guard (NULL denies) and `EXECUTE` granted to `authenticated` + `service_role` only.
  They are callable from an admin browser session; the restricted read-tool role cannot
  call them, so verification is done through the live app session, never an inline copy.
- Exposed in Admin → Data Quality as two cards: "Invoices that do not reconcile" and
  "Overpaid invoices (surplus held)".
- Verified live from an admin session: 93 documents checked, **0 drifting**.
  Surplus held: INV-2026-0025 50.00, INV-2026-0027 43.34.
- INV-2026-0027 history: both double-submit duplicates (−20.00 and −5.30) are reversed
  with audit notes; remaining −43.34 is genuine overpayment from operator test payments.

### Item 0b — DONE (14 Aug 2026): surplus becomes client credit automatically
Decision taken: automatic at payment time, plus a one-off backfill of both known cases.

- `receipts_create_overpayment_lot()` fires **AFTER INSERT on receipts**, i.e. in the
  same transaction as the payment. A payment can no longer land without its credit lot.
  It takes `pg_advisory_xact_lock` per invoice, and only lots the *incremental* surplus
  not already lotted, so repeat payments never double-count.
- Unique index `credit_lots_one_per_receipt` on `source_receipt_id` is the hard backstop.
- Expiry: 12 months, configurable per organisation via `organisations.credit_expiry_months`
  (global fallback `app_settings.credit_lots.expiry_months`), resolver
  `credit_lot_expiry_months(org)`. `refundable_to_cash = false` — credit only, never cash.
- `void_credit_lot(lot, reason)` (admin/accounts) voids the lot, zeroes remaining, appends
  the reason to notes, and **never writes to `receipts`** — same discipline as credit notes.
  Refuses if the lot has a non-shadow application.
- Provenance column `credit_lots.created_via` ∈ auto | manual | backfill.
- Backfill applied: exactly **2 lots, 93.34 total** (INV-2026-0025 50.00,
  INV-2026-0027 43.34), both `created_via = 'backfill'`, expiring 2027-08-14.
- Proof: real-write test inserted a 10.00 surplus receipt on INV-2026-0027 → an `auto`
  lot of 10.00 tied to that receipt appeared in the same write; test rows then removed
  (cash on 0027 back to 66.10, 13 receipts). Two live defects were caught by this
  write test that read-only checks had missed (`patients.org_id` and `receipts.created_by`
  do not exist) — both fixed before the proof passed.
- Parity: `pre_step0b` and `post_step0b` identical — permission 1152/200 hash 4a202c35,
  project 352/48 hash 4e6334c8.

### Noted for handover
Test payments on INV-2026-0027 are permanent history. A reversal-based (never delete)
cleanup of those entries is the final step before returning to the origin workspace.

## Item 7 addendum (2026-08-14)
- Relational chips for findings, remarks and plan options now deep-link AND focus the row (`src/hooks/useFocusTarget.ts` + `data-focus-id`).
- Parity snapshot `post_items_3_7`: 1152 permission cells / 352 project cells — identical to `post_step6`.
- Remaining: item 4 (procedure -> invoice), item 5 (plan -> estimate), then item 6 (backup/restore).

## Corrective turn — items 3 & 7 (audit results)

### Item 3 — soft delete
- Convention + registry: `src/lib/soft-delete.ts` (`isRowDeleted`, `aliveOnly`, `softDeletePatch`), documented in `docs/soft-delete-convention.md`.
- Lint check: `scripts/lint-soft-delete.mjs`, wired into `npm run lint`, baseline `scripts/soft-delete.baseline.json` = 78 known unfiltered reads; the check fails on any NEW one.
- Audit: 114 query sites reviewed, 36 corrected (21 presets, 3 invoices, 9 receipts/findings, 3 misc).
- Deleted-row inventory today: assets 20, clinical_findings 5, invoices 3 (417.00 base), case_requests 2, presets 1, expenses 1, treatment_plan_options 1, patients archived 0.
- Money impact: revenue/receipt queries were already filtering `is_deleted`; the 417.00 of deleted invoices was never counted in totals. Patient counts and production dashboards were unaffected (no deleted rows in those tables).
- Remaining 78 baselined reads are non-reporting paths (single-row fetch by id, admin data-quality views that intentionally show deleted rows).

### Item 7 — notification keys
`public.notification_key_reconciliation()` now returns a verdict per key. Current state: 0 GAP,
17 handled by server rules, 25 app-triggered (a rule would double-send), 4 audit-only,
8 dot-vs-underscore aliases resolved, 18 dormant (template ready, event not yet emitted in this data).
Three real missing notifications closed with new rules: `booking.approved`, `invoice.cancelled`,
`invoice.credited`.
Chips: work-order/job navigation fixed (`/production/:id` -> `/production/job/:id`,
notification link regex `/workorder/` -> `/work-order/`).

## Item 4 — procedure → invoice bridge (2026-08-14) — DONE

**The action.** `public.bill_procedures(_patient_id, _procedure_ids default null)`
turns completed, unbilled procedures into invoice lines. Deliberate only: nothing
is billed when a procedure is completed. The register is the entry point.

**Where it appends.** Only to an OPEN DRAFT standard invoice for that project
(`status='draft' AND is_locked=false AND is_deleted=false AND parent_invoice_id IS NULL`).
If none is open, a new draft is minted through `next_document_number('INV', …)` and the
result carries `opened_new_because_existing_closed`, which the UI surfaces as
"the existing invoice was already sent or paid, so a new draft was opened".
Sent / paid / cancelled / locked documents are never read for update.

**Idempotency — in the database, not the UI.** Three independent layers:
1. `pg_advisory_xact_lock(hashtext('bill_procedures:' || patient_id))` serialises
   concurrent and double-submitted calls for the same project.
2. Selection is `invoice_id IS NULL AND COALESCE(billing_status,'unbilled') <> 'billed'`
   under `FOR UPDATE`; the final `UPDATE … WHERE invoice_id IS NULL` re-checks.
3. New trigger `trg_procedures_block_rebill` refuses to move a procedure that already
   points at an invoice onto a different one (`check_violation`). Unbilling — clearing
   `invoice_id` — stays allowed for admin repair.
Every nullable comparison is `COALESCE`d, including the `items → procedure_id`
dedupe key (`COALESCE(it->>'procedure_id','')`) — the receipt-duplicate NULL lesson.

**Register.** `public.unbilled_procedures_register(_patient_id default null)`;
per-project and global, with fee and `age_days`. Filters the authoritative
soft-delete columns (`procedure_records.is_deleted`, `patients.archived_at`) and
`can_access_patient(auth.uid(), …)`. UI: `src/components/billing/UnbilledRegister.tsx`,
mounted on Billing (global) and Clinical → Procedures & Ledger (per project), routed
through `SubmitButton` + `useSubmitGuard` with stage labels.

**Live proof (14 Aug 2026).**
- `bill_procedures_selftest()` → `{"pass": true, "attribution_enforced": true,
  "run1_billed": 1, "run1_amount": 42.00, "run2_billed": 0,
  "run2_reason": "nothing_to_bill", "invoice_line_count": 1, "rebill_blocked": true}`.
  Failing-first: the test first tries to complete a procedure with no performer and
  is refused by `enforce_procedure_attribution`, then bills, then retries.
- Existing invoices untouched: `count + md5` fingerprint over
  `(id, invoice_number, status, amount_usd, balance_due, items, updated_at)` for all
  98 documents is `0528470d009cf89b84a5ebe93f405418` before and after.
- `invoice_reconciliation_report()` returns 0 rows — zero drift across all documents.
- Access parity `post_item4` vs `post_items_3_7`: 0 changed cells (1152/200 permission,
  352/48 project).
- Register today: 3 unbilled procedures — Apicoectomy 6500.00 (72d, Liam Hayes),
  hb 10.00 (61d) and biopsy accession 5.00 (61d) for Safa Juma.

Not done here, by instruction: no consultant rate-card activation (all procedure
records still attribute to the single admin login), no silent auto-billing.

**Remaining: item 5 (plan → estimate), then item 6 (backup/restore safety).**

## Item 5 — plan → estimate bridge (2026-08-14) — DONE

Database (all rules server-side, not UI):
- `public.estimate_from_plan_option(_option_id, _mode, _plan_id)` — carries a plan
  option's pricing and line items into an estimate. Deliberate action only; nothing
  is quoted automatically when a plan is published.
- Three-layer idempotency, same shape as item 4: advisory lock per plan option,
  COALESCE'd `plan_line_key` dedupe inside the target draft, and the
  `invoices_plan_option_draft_uidx` partial unique index plus
  `trg_invoices_block_plan_option_repoint`. A retry adds 0 lines and creates no
  second estimate (`reason: already_quoted`).
- Immutability respected: only an open DRAFT estimate is appended to. A sent,
  approved, rejected or locked estimate is never modified — a fresh draft is minted
  and the UI says so. draft → sent → approved|rejected machine untouched.
- `public.unquoted_plan_options_register(_patient_id)` — planned but never quoted,
  per project and global, with age. Filters authoritative soft-delete columns
  (`treatment_plan_options.is_deleted`, `invoices.is_deleted`, `patients.archived_at`).

Client:
- `src/services/estimate-bridge.ts` — single entry point, rules documented.
- `src/components/billing/UnquotedRegister.tsx` — mirror of `UnbilledRegister`;
  SubmitButton + useSubmitGuard with stage labels ("Resolving draft estimate",
  "Carrying plan lines across"). Read-only for roles without invoice edit rights.
- Mounted globally in `src/pages/EstimatesList.tsx` and per project in
  `src/components/clinical/TreatmentPlanOptionsPanel.tsx`.

Verification: `plan_estimate_selftest()` pass (run1 +2 lines / run2 +0
`already_quoted`, repoint blocked, duplicate draft blocked, sent estimate
untouched). Invoice fingerprint for all 98 documents unchanged
(`b5fa86eee8d1e30b2f49b938bfcaaefa`). Parity `post_item4` vs `post_item5`: 0 changed
cells (1152/200, 352/48). Reconciliation clean. Register currently surfaces Liam
Hayes (iopppop, 6,500.00, 72d).

**Remaining: item 6 (backup/restore safety).**

## Item 1(c)+finance close-out records (2026-08-14)

### 1. The contribution engine runs in SHADOW mode, at invoice grain

`contribution_postings` rows are accrued automatically at receipt time from the
active rate card + settlement term, with the rate **frozen** onto the posting
(`claims_protect_frozen_rate`). Nothing pays out, nothing nets off an invoice,
and nothing is user-visible beyond the read-only Contribution Ledger.

Proven once end to end: posting `430f36f0` — 590.00 accrual on 5900.00
collected, 10% frozen at 17:31:32, snapshotted to Hasnein Rashid, traced to
INV-2026-0028.

**Promoting shadow → live is a separate, deliberate switch.** It must NOT happen
until all six `procedure_records` rows have `performed_by_entity_id` resolved.
Until then, procedure-grain attribution is unreliable and any payout computed
from it would be wrong even though the arithmetic is correct.

### 2. `emit_event` client call sites — booked follow-up, not done

`public.emit_event` is `SECURITY DEFINER`, now hardened to force the actor to
`auth.uid()`, and `EXECUTE` is restored to `authenticated` so existing client
call sites keep working. The correct long-term pattern is trigger/server-side
emission only: the client should never decide that a domain event happened.

Migrate the call sites in `src/lib/billing.ts` and its siblings to
trigger/server emission, then revoke `authenticated` EXECUTE again. Booked as
follow-up; deliberately not done in this pass.

### 3. `patient_notes` foreign key

The 8 orphan `patient_notes` rows (7 DEMO-INV- seed rows from 22 May, 1 "ZZ
selftest procedure") were deleted; 81 real rows remain, all resolving.
`patient_notes.patient_id → patients(id) ON DELETE CASCADE` is now in place, so
all 14 clinical/billing tables audited in this pass enforce their project link.

---

## Deferred — deliberately not in this release (16 Aug 2026)

Each of these is a known, scoped gap. None of them blocks day-to-day use, and
each is listed here so it is a decision rather than an oversight.

| Item | Why it is safe to defer | What is lost meanwhile |
|---|---|---|
| **Storage backup export** (clinical PDFs + manifest, ~166 unique files) | Point-in-time database recovery is enabled and CLOSED, and the files themselves live in managed object storage with its own durability. | No self-serve offline copy of the clinical files; a bulk export would have to be run on request. |
| **Slide-over consolidation** | Every panel works today; the inconsistency is stylistic (some open as sheets, some as dialogs). | Minor visual inconsistency between modules. |
| **Floating layer** (unified FAB / quick-action layer) | The per-page actions all exist and are reachable. | Extra clicks on mobile. |
| **Progressive help hints** (`user_preferences`-backed first-run tips) | Nothing depends on it; the user manual covers the same ground. | New users lean on the manual instead of in-product hints. |
| **Circle turns 6–14** | Turns 1–5 are complete and proven: circles exist, are administrable, grant tools/documents, auto-create from entities, and participate in project access with byte-identical parity. Later turns are additive reach, not corrections. | Circles cannot yet drive the remaining surfaces (finance scoping, notifications, reporting). |
| **DPDP compliance programme** | Consent capture, audit logging, legal hold, retention columns and soft-delete convention are all in place as building blocks. | The formal programme (notices, data-principal request workflow, grievance officer, retention enforcement job) is not built. Note: the one failure mode with real DPDP consequence — cross-tenant visibility — was explicitly swept for and found clean; see `docs/role-access-matrix.md`. |

### Open findings from the per-role sweep (see `docs/role-access-matrix.md`)

- Three seats (`manager`, `sales`, `agent`) see **zero projects** because they hold
  no record assignment. Contained, already surfaced in Admin → Data Quality as
  "People whose access grants zero projects". A Circle does not fix it.
- A finance-role **member** can list all organisation *names* (not their data).
  Organisation-name disclosure only; recorded, not changed.

---

## MCP / public API surface — verified live (17 Aug 2026)

> **Read this before reporting "missing data" from the API.** The MCP surface returns a
> **tenant-scoped view**, not the whole database. Projects outside the token holder's
> scope do not appear at all, and an entity name the token holder may not read
> (`clinic_name`, `doctor_name`, `lab_name`) resolves to `null` rather than being
> disclosed. Both behaviours are the scoping working as designed — they are not gaps in
> the data. To tell them apart, query the same rows with a platform-admin token or with
> live SQL: if the row and the name are present there, scoping is the explanation.

Verified by *calling* the endpoints over HTTP as a real signed-in user, not by
reading code. Tokens were minted through the app's own OAuth flow (dynamic
client registration → authorize → consent → code exchange), so the calls went
through exactly the path an external integration uses.

### Endpoint results

| Tool | As `test.doctor` (has data) | As `test.viewer` (no grants) |
|---|---|---|
| `tools/list` | 200, 5 tools listed | 200, 5 tools listed |
| `search_projects` | 200, returns TEST-001…008 with doctor/clinic/lab names | 200, `[]` (correct: no access) |
| `get_project` | 200, project + 6 notes + 1 treatment plan + 1 appointment + 1 invoice | 200 `isError`, "Project not found or not accessible." |
| `list_inbox` | 200, 1 item (reschedule request) | 200, `[]` |
| `list_upcoming_appointments` (14d / 60d) | 200, 1 confirmed appointment | 200, `[]` |
| `list_upcoming_appointments` (project-scoped) | 200, `[]` — correct: TEST-001's only appointment is **8 Aug, completed**, i.e. in the past | 200, `[]` |
| `add_project_note` | 200, note created (test note deleted afterwards) | 200 `isError`, RLS refusal |

No endpoint errors remain. The viewer results are refusals and empty lists, not
crashes — an integration gets a meaningful answer either way.

### The two reported findings

1. **`list_upcoming_appointments` "column appointments.title does not exist"** —
   fixed. It now selects `type`, `status`, `appointment_date`, `start_time`,
   `end_time`, `notes` and derives a `label` / `starts_at_local`.
2. **`get_project` empty `treatment_plans` / `appointments` / `invoices`** — this
   was the same class of bug plus a second, worse one. `treatment_plans` has no
   `patient_id` (it hangs off `phases`), `invoices` uses `amount_usd` not
   `total`, and every sub-query result was being collapsed with `?? []`, so a
   failed query was indistinguishable from "no rows". Joins corrected and
   sub-query errors now propagate into the tool response. The seed data was
   correct all along.

### Systematic sweep result

A new build guard, `scripts/lint-schema-drift.mjs`, checks every `.select()` /
column reference in the MCP tools, server functions and API routes against the
generated database types. First run surfaced **22 real drifted references**
across 8 files (consent editor, credit ledger, case pulse, clinical notes,
catalogue dependencies, agent pulse monitor, and the two MCP tools). All 22 were
corrected; the guard is wired into `lint` and `build` at a **zero-drift
baseline**, so a fifth instance fails the build instead of reaching an
integration. Separately, 302 `?? []` / `|| []` sites were reviewed; the 24 on the
MCP / API / server-function surface now propagate errors instead of swallowing
them.

## Release step: MCP / API changes require a publish

**The MCP server is not a separate service.** `/mcp`, `/.mcp/invoke-tool/*`,
`/.well-known/oauth-protected-resource` and every route under `src/routes/api/`
are server routes inside this app's build. Each host therefore serves its own
build:

| Surface | Served from | Updates when |
|---|---|---|
| Preview host (`id-preview--…lovable.app`) | preview build | every saved change |
| `inkd-portal-guardian.lovable.app` / `inkd.snaponbraces.com` | published build | **only on Publish** |
| Database migrations, RPCs, RLS | live database | immediately |
| Supabase edge functions | function runtime | immediately |

Consequence, and it has bitten twice (email queue processor, MCP tool fixes):
a fix can be correct, verified internally against preview, and still leave an
external integration on stale behaviour — the app looks fixed while the API
surface is not.

**Release checklist for any MCP tool, server function or `src/routes/api/*` change**

1. Land the change and run `bun run lint` (includes the schema-drift guard).
2. Verify against the preview host.
3. **Publish.**
4. Re-verify against the *published* host with a token minted against that
   host's OAuth issuer — never reuse a preview-minted token, and never treat a
   preview pass as proof the integration is fixed.
5. If the caller is an external connector, re-run its own call once after the
   publish completes (~1 minute).

## 2026-08-17 MCP verification against published host

The schema-drift fixes to `get_project` and `list_upcoming_appointments` were
verified from outside against `https://inkd.snaponbraces.com`:

| Tool | Result |
|------|--------|
| `list-tools` | Returns catalog |
| `search_projects` | Resolves `TEST-001` correctly |
| `list_upcoming_appointments` | No `title` column error; returns `starts_at_local` and `label` |
| `get_project` for `TEST-001` | Returns `notes`, `treatment_plans`, `appointments`, `invoices` with no `amount`/`title` errors |
| `list_inbox` | Returns actionable items |

During the external smoke-test, `requireOAuthClientClaim` was temporarily set to
`false` so a direct Supabase browser session token could exercise the tools.
That override was **reverted** in `src/lib/mcp/index.ts` and a second publish
was performed. Verified after the second publish: the same direct session token
now receives `401 Unauthorized`, proving the OAuth-client claim requirement is
again enforced on the production host.

## 2026-08-18 Turn C — Workspace Setup coherence (presentational)

All four items are read-path / navigation work. No policy, RPC or grant changed,
so access parity is expected byte-identical and no snapshot pair was taken.

| Item | What shipped | Where |
|---|---|---|
| 7 — Zero-access panel (highest value) | A signed-in non-admin, non-patient user whose access resolves to **zero projects** now sees a named explanation — "You're not linked to a clinic or lab yet — ask your administrator" — with their own name and the administrator contact from `app_settings.org_profile`, instead of an empty dashboard. Nine of fourteen test logins were in exactly this state. | `src/components/ZeroAccessPanel.tsx`, `src/components/ZeroAccessGate.tsx`, wrapped in `src/pages/RoleHome.tsx` |
| 5 — "View as" on every person row | One shared control replaces the inline impersonation code, present on both People surfaces. Read-only by default; the banner and the write opt-in are unchanged. | `src/components/ViewAsButton.tsx`, `src/pages/TeamManagement.tsx`, `src/pages/OrganisationDetail.tsx` (People tab) |
| 6 — Numbered stepper from real data | Organisation → Owner → People → Access → Modules. Each step is marked done/not-done by **counting live rows** (`organisations`, `entity_users` owner/member rows, `user_assignments`, `org_modules`) and names the organisations still missing it, rather than reporting an aggregate that could hide a half-finished tenant. Creating an organisation now lands on that organisation's People tab (step 2) instead of returning to the list. | `src/components/workspace/SetupStepper.tsx`, `src/pages/WorkspaceSetup.tsx`, `src/pages/Organisations.tsx`, `src/components/organisations/NewOrganisationDialog.tsx` |
| 8 — Navigation honesty banners | `/settings`, `/team`, `/admin/roles` and `/admin/identity` state that they are one tab of Workspace Setup and link to their home there. Hidden automatically when the same page is mounted *inside* Workspace Setup, so the banner never appears twice. | `src/components/WorkspaceSetupBanner.tsx` + the four pages |

**Verification, stated honestly.** Typecheck clean; all three build guards green
(schema-drift 0 with write-path coverage, uncapped queries 243 at baseline,
soft-delete 77 below baseline 78). A signed-in browser pass was **not** possible
this turn: the workspace has no injected preview session
(`LOVABLE_BROWSER_AUTH_STATUS=signed_out`) and session minting is disabled for
this project, so `/workspace-setup` and `/team` both render the sign-in screen to
the harness. The stepper's done/not-done marks and the zero-access panel
therefore rest on static verification only and should be eyeballed once while
signed in as an admin, and once as one of the four zero-project logins.

**Email domain note.** No email configuration was touched this turn. Delivery
remains bound to `info.inkd.snaponbraces.com`, which belongs to the original
workspace; while working from the current workspace, expect auth and
notification sends to fail until the domain is reconfigured there. Nothing in
Turn C depends on email.

## One definition of "does this person have access" (2026-08-18)

`public.user_visible_project_count(uuid)` is now the single answer, used by all
four surfaces: the zero-access gate/panel, the Access step of the setup stepper,
and the Data Quality audit `assignments_zero_projects`. It counts projects via
`can_access_patient`, so Circle-derived access counts; platform admins short-circuit
to all live projects. `assignment_grant_preview` remains only for the pre-save
preview of an assignment that does not exist yet.

Old narrow rule (assignment record has projects) vs new shared rule, all 20 accounts:
- Old reported 1 offender (Dr. Kavita). New reports 7 accounts at zero projects:
  ZZ TEST Dispatch, ZZ TEST Customer Agent, ZZ TEST Manager, ZZ TEST Sales,
  ZZ TEST Viewer, Dr. Kavita, Legacy Account (retired login).
- Four accounts the old audit under-reported as having "no granting assignment"
  in fact reach projects through a Circle: ZZ TEST Coordinator (8),
  ZZ TEST Production (8), ZZ TEST Designer (8), testkd (1).
- Three platform admins were mis-classified by the old rule (0 assignments, 31 projects).

Parity: `turnb_post2` vs `post_shared_visibility_definition` — 2060 comparable rows,
0 differences. The definition change is reporting only; no grant moved.

Administrator contact for stranded users: `app_settings.key='org_profile'` (email +
phone), edited at Workspace Setup → Organisations → Org Profile (also Settings →
Org Profile). Blank email means the panel's "Email the administrator" button does
not render. Messages remains reachable at zero access: `/messages` allows every
non-patient role, `profiles` SELECT exposes the internal staff directory, and
`communications` INSERT only requires `sender_id = auth.uid()` with `case_id` null.

## 2026-08-18 Final verification pass (verify-only, nothing built)

Executed as real signed-in sessions (server-minted tokens through the Data API,
RLS on) and as service-role SQL where noted. No policy, function, grant or row
was changed in this turn.

### 1. Stranded-login render (test.sales@inkd-test.local, live)
Renders the not-linked state on `/`:
> "You're not linked to a clinic or lab yet — Ask your administrator to link your
> account so your projects appear here." … "Administrator: info@snaponbraces.com"

The org profile email is now published, so the **Email the administrator** button
renders and points at
`mailto:info@snaponbraces.com?subject=Access%20request&body=…(ZZ TEST Sales, role sales) is not linked to a clinic or lab, so I see no projects…`
The "Message the administrator" action (server-side `message_platform_admins`)
also renders alongside it.

### 2. Dr. Kavita — linked-but-idle state (real account 007.kavita@gmail.com, live)
`user_visible_project_count` = 0, `user_access_links` = `[circle: Dr. Kavita Kumar, clinic: Dr. Kavita Kumar]`.
Her session renders the idle state, not the fault state:
> "No cases yet — You're linked to **Dr. Kavita Kumar**, but there are no cases
> under it yet. Cases will appear here as they are created." … "Nothing is wrong
> and nothing needs doing — your account and its link are set up correctly."

### 3. Self-tests and guards — all green
| Check | Result |
|---|---|
| `circle_turn1_selftest` | all checks passed (member validation, duplicate refusal, orphan report 0, manager can add but cannot create/rename, non-lead reads 0 rows) |
| `circle_turn5_checks` | 5/5 passed (never NULL, join grants, leave revokes, cleanup clean) |
| `invoice_transition_selftest` | 12/12 as expected; `scratch_rows_remaining: 0` |
| `credit_note_selftest` | all as expected; original invoice byte-identical (md5 51ef5e1a…), over-credit / draft-credit / edit-issued / bypass all blocked |
| `identity_writes_selftest` | patients, appointments, case_requests, user_assignments all ok; resolver blank→null, exact→match, unknown→null |
| `bill_procedures_selftest` | pass; re-bill blocked, attribution enforced, run2 `nothing_to_bill` |
| `credit_lot_selftest` | pass; lot created in the receipt transaction, `void_credit_lot` never writes receipts |
| `invoice_reconciliation_report` | 2 rows, both **unnumbered `draft`** test-world documents (12,000 and 45,000) where `balance_due` is still 0 because nothing has been issued. **Zero issued/numbered documents drift.** |
| `lint-schema-drift` | OK — 4557 read refs, 1230 write payload keys, 251 rpc args |
| `lint-uncapped-queries` | OK — 243, at baseline |
| `lint-soft-delete` | OK — 77 unfiltered reads, below baseline 78 |

### 4. Live SQL invariants
`tables_without_rls = 0`, `rls_enabled_but_no_policies = 0`,
`security_definer_functions_without_search_path = 0`,
`paid/partially_paid invoices unlocked = 0`, issued-document reconciliation drift = 0.

### 5. Open finding — CRM Hub is not org-scoped (reported, not changed)
Measured through RLS as real logins:

| login | settings_entities | staff profiles | case_requests | visible projects |
|---|---|---|---|---|
| test.sales | 16 | 7 | 26 (draft 10 / submitted 1 / completed 15) | **0** |
| test.agent | 16 | 7 | 26 (same) | 0 |
| test.coordinator | 16 | 7 | 26 (same) | 8 |
| test.admin (platform admin) | 16 | 20 | 26 (same) | 31 |

- `settings_entities` has policy `Authenticated can read entities` — `USING (true)`.
  Every authenticated account reads every clinic, doctor and lab **including the
  `email` column**. The 23 rows in the UI are 16 entities + 7 internal profiles.
- `case_requests` has `Staff can read case requests` — unconditional for
  `sales`, `customer_agent`, `coordinator`. The funnel's "Filtered by RLS" label
  is technically true (RLS is on) but **the numbers are identical to the
  administrator's**, so the label implies a tenant filter that does not exist.
- Consequence today: a login with **0 visible projects** sees the zero-access
  panel on the front door and the complete contact directory in CRM Hub.
- No leak today (one real organisation); this breaks on the second tenant.

### Deferred list (agreed, not done)
1. **Email delivery** — domain belongs to the original workspace; the four PGMQ
   helpers (`enqueue_email`, `delete_email`, `move_to_dlq`, `read_email_batch`)
   lose `search_path` on every reprovisioning and must be re-applied **after**
   provisioning, never by migration alone.
2. **CRM org scoping** — replace `USING (true)` on `settings_entities` with an
   org/Circle-derived predicate, scope `case_requests` staff reads the same way,
   and either scope or relabel the funnel. Access-parity snapshot required
   before and after; this moves grants, so it is a one-change turn.
3. **Test-world data** — retained deliberately in the live database for internal
   testing (14 `ZZ TEST` logins, 8 projects, 2 draft documents).
4. **Cosmetic** — 10 `settings_entities` rows still carry `@dummy.local`
   addresses from deleted logins; they read as real contacts in CRM.

## CRM tenant scoping — DONE (18 Aug 2026)

The blocking prerequisite for onboarding a second organisation. Three parts, one boundary.

### What changed

- `public.can_read_entity(_user, _entity)` — one shared, `SECURITY DEFINER`, `search_path=public`
  definition of directory visibility: platform admin, live `entity_users` membership,
  `user_assignments.assignment_entity_id`, Circle (resource or `source_entity_id`), or same
  `org_id` as one of the viewer's live memberships.
- `settings_entities`: `Authenticated can read entities USING (true)` **dropped**, replaced by
  `Scoped read of entities USING (can_read_entity(auth.uid(), id))`. Admin policies untouched.
- `case_requests`: `Staff can read case requests` (unconditional role check) **dropped**, replaced
  by `Staff can read scoped case requests` — own row, accessible project, or a readable
  clinic/doctor/lab.
- Inquiry funnel: no logic change (it is one RLS-bound query); footer relabelled from
  "Filtered by RLS" to "Scoped to the clinics, doctors and labs you can see".

### Legacy text-match fallbacks — counted before shipping

| Fallback | Rows relying on it | Decision |
|---|---|---|
| `user_assignments.assignment_value` text match | **0** | **dropped** — FK only |
| `case_requests.clinic_name` (no `clinic_id`) | **0** | **dropped** |
| `case_requests.doctor_name` (no `doctor_id`) | **16** | kept, to be removed after backfill |
| `case_requests.lab_name` (no `lab_id`) | **14** | kept, to be removed after backfill |

18 distinct rows carry the doctor/lab text identity (mostly `Mr. Pan Dental Admin Pan Dental` /
`Pan Dental Surgery`, plus `Apeksha Anand` and `Hasnein Rashid`). Backfill those FKs and the two
remaining text branches can be deleted from the tenant predicate.

### Measured counts per real signed-in session (password grant, through RLS)

| Login | entities before | entities after | staff profiles | case_requests before | after |
|---|---|---|---|---|---|
| test.sales | 16 | **0** | 7 | 26 | **0** |
| test.agent | 16 | **0** | 7 | 26 | **0** |
| test.coordinator | 16 | **2** | 7 | 26 | **1** |
| test.admin | 16 | **16** | 20 | 26 | **26** |

Numbers now differ by role. Platform admin still sees all 16 entities and all 26 live inquiries.

### Parity — direction check passed

`pre_crm_scoping` vs `post_crm_scoping`: permission 1440 rows / 331 granted, project 620 / 93,
checksums byte-identical (`a7605cc8…`, `f7fd19cb…`). The migration itself asserts 0 cells moving
`false → true` and would have aborted otherwise. Cells removed here are CRM reads, which the
parity probe does not model — they are evidenced by the measured table above.

### Case creation still works

Proven live after the change, both logins, insert → readback → cleanup:

- `test.coordinator` picker resolved `clinic:ZZ TEST Northgate Dental Clinic`,
  `doctor:ZZ TEST Dr. Doctor`; insert wrote `clinic_id 579b5134…`, `doctor_id cc770255…`.
- `test.admin` picker resolved 10 records; insert wrote `clinic_id ae0f0bb3…`,
  `doctor_id f9b7bfd4…`.

Non-admin pickers in `CaseSubmission.tsx` already build from the assignment-derived **name** list,
not from a table read, so scoping the directory cannot starve them.

### `profiles` — NOT closed, and it is a blocking prerequisite too

Measured after this change: all three non-admin logins still see **7** profile rows; admin sees 20.
The policy is `Authenticated can read staff directory USING (is_internal = true)` — 6 internal
profiles plus the viewer's own row — and `profiles` carries `email`, `display_name` and
`clinic_name`. That is the same leak one table over: once organisation B exists, an org-A sales
user will read org-B staff names and emails.

Answer to the direct question: a shared staff directory is **not** acceptable by design here.
`profiles` must be org-scoped (or reduced to `display_name` only for cross-org viewers) before a
second real organisation is onboarded. After this turn the CRM boundary is drawn; the staff
directory boundary is not. Half unblocked, and this is the remaining half.

### Guards after the change

`lint-schema-drift` OK · `lint-uncapped-queries` 243 at baseline · `lint-soft-delete` 77 (baseline
78) · `tsgo` clean.

## Vendor parties (fifth entity type)

`vendor` is now a first-class value of `settings_entities.entity_type`, alongside
clinic / doctor / lab / company. The dead `is_vendor` flag is no longer the model.
Vendors get a Circle like any other entity, appear in CRM, and are linkable from
`vendor_orders.vendor_entity_id`. `OutsourceDialog` now requires picking a vendor
entity and locks name/email from that record instead of accepting free text.

### What a vendor CANNOT do

A vendor is a party you transact with, not a party who logs in. By default:

- **No login.** No `profiles` row and no auth user is created for a vendor entity.
- **No project access.** A vendor's Circle grants nothing through
  `can_access_patient`; `user_visible_project_count` returns 0 for any account
  assigned only `vendor`.
- **No clinical, billing or staff-directory read.** A vendor entity is a record
  others read, not an identity that reads.

`vendor` exists in `ASSIGNMENT_TYPES` only so staff can be attributed to a vendor
relationship. Giving a vendor a login is a future, explicit decision — it is not
what creating a vendor entity does today.

### The `email_sent` lie, corrected

`approve_device_lot_production` / `approve_lot_production` previously created the
order at status `email_sent` while dispatching nothing. New orders now start at
**`ready_to_send`**, and the logged `vendor_request` communication states plainly
that no message was dispatched. `email_sent` is now set manually by staff *after*
they actually contact the vendor. The 48h stuck-order check in
`agent-pulse-monitor.server.ts` covers both statuses.

### Verification

Parity snapshot `post_vendor_type` taken after the trigger migration:
permission 1440 rows / 331 granted `a7605cc8…`, project 620 rows / 93 granted
`f7fd19cb…` — unchanged from the pre-change baseline. All 7 build guards pass;
`lint-soft-delete` 78 at baseline; `tsgo` clean.

End-to-end vendor proof could not be completed from SQL: `approve_device_lot_production`
gates on `can_access_patient`, which is correctly false for an unauthenticated
session, and no preview session was available this turn. The path needs one
click-through from a signed-in admin to be counted as proven.
