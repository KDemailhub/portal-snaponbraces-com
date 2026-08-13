# Pre-production review — verified findings, program plan, and decisions I need from you

Everything below was checked against the live database and the current code today. Where my check
contradicts your note, I say so.

## Part A — finding-by-finding verdicts

### Security

**A1 — patient-portal-photos is public. CONFIRMED (defect, by intent-drift).**
Live buckets: `case-files` private, `kb-assets` private, `tools` private, `patient-portal-photos` **public**,
`branding` public, `product-images` public. No bucket has a size or MIME limit.
Confirmed too: `src/lib/asset-url.ts` hard-codes `case-files` in both the URL regex and `createSignedUrl`;
`get-companion-asset-url.server.ts` does the same. There is exactly **1** `patient_companion_records` row, its
`storage_path` **is NULL**, and its `file_url` is a `/object/public/...` URL — so your read is right: that path
returns `no_path` and only renders because the bucket is public. `assets`: 172 of 295 rows store full
`http…` URLs rather than paths.
Plan: (1) make both resolvers bucket-aware (derive bucket from the URL, allow-list private buckets);
(2) backfill `storage_path` + normalise the 173 URL rows; (3) copy objects into `case-files` (or keep the
bucket and just flip it private — cheaper, see Part E Q1); (4) flip `public=false` last.
`branding` stays public (login screen has no session). `product-images` is a separate decision.

**A2 — anonymous upload policy. CONFIRMED (defect).**
`ppp_patient_link_upload` is `INSERT … TO anon, authenticated` with the only check being a UUID-shaped
first folder segment. Anyone can write unlimited files of any type. No bucket has `file_size_limit` or
`allowed_mime_types` set anywhere.
Plan: server function validates the share token → issues a signed upload URL → policy narrowed to
`service_role`/authenticated only. Set per-bucket size + MIME limits (applies to new uploads only).

**A3 — no attempt limiting on token/PIN endpoints. CONFIRMED.**
`check_edge_rate_limit` exists and `src/lib/rate-limit.server.ts` wraps it, but only
`create-user`, `manage-user`, `appointment-change-decide` and `get-shared-report` reference it.
`booking-link-resolve`, `aligner-confirm-token`, `get-companion-asset-url` have zero rate-limit code;
`estimate-resolve` mentions rate but needs a read-through. PIN comparison in `get-shared-report` is a
plain hash compare with unlimited retries.

**A4 — password_hint. CONFIRMED and worse than stated.**
12 of 13 profiles have a hint but only 8 profiles are `@dummy.local` — so at least 4 hints belong to real
users. It is read *and written* in the UI: `src/pages/TeamManagement.tsx` (list, edit dialog, set-password
dialog). Storing a password hint next to an email is a DPDP-relevant weakness.

**A5 — SECURITY DEFINER without search_path. CONFIRMED, exactly the four named**
(`enqueue_email`, `delete_email`, `move_to_dlq`, `read_email_batch`). Every other definer function is set.

### Silently broken

**A6 — email. CONFIRMED broken, but the numbers have moved.**
Only 3 cron jobs exist: `purge-expired-voice-notes`, `purge-old-ai-cache`, and
`event-dispatcher-every-minute` (which posts to `/api/public/tasks/event-dispatcher`, and that function
contains no email-queue code). **Nothing schedules `/lovable/email/queue/process`** — that is the missing
dispatcher; the migration is the likely cause.
Queue reality today: `q_transactional_emails` = **0 pending**, `q_transactional_emails_dlq` = **10**,
auth queues empty. So the "31 pending" is stale; the surviving artefacts are the 10 DLQ messages from the
May sender-domain mismatch. Minimal finish list: add the cron for the queue processor → confirm the
domain in Cloud → send one test → decide the DLQ 10 (Part E Q4).

**A7 — profiles self-read-only. CONFIRMED, and it does break teamwork.**
Policies: read own, admin reads all, insert/update own. Nothing else. So every non-admin sees only their
own row from `profiles`. Mitigation already partly exists: components read `profiles_public` in places
(e.g. `ProcedureExecutionInline`), but both views are `security_invoker`, which means they inherit the same
self-only RLS — so display names collapse to "unknown" for non-admins in pickers, remark authors, audit
rows and kanban cards. Safest mechanism: one consolidated **`security_invoker = off`** view exposing only
`user_id, display_name, avatar, is_internal`, granted to `authenticated`.

### Data integrity / finance

**A8 — money. CONFIRMED with an important correction.**
No `double precision` money columns exist — everything is `numeric`. But **every** money column is
unscaled `numeric` (precision/scale NULL), so Postgres stores whatever JS sends, verbatim. Live proof:
invoice `INV-20260512-e220fd0d` has `amount_usd = balance_due = 110.60000000000001`, and
`INV-2026-0025` has `balance_due = 39.900000000000006`. The bug is JS float arithmetic + no column scale,
not a column type family. Fix = `numeric(14,2)` (`numeric(14,6)` for FX) + one rounding helper used by
every computation + a one-time `round(col,2)` reconciliation.

**A9 — invoice_number uniqueness. ALREADY FIXED.**
`invoices_invoice_number_uniq` unique partial index exists (global scope, `WHERE invoice_number IS NOT NULL`).
Remaining question is only global vs per-series/year, and gap-free numbering (Part E Q6).

**A10 — negative stock. CONFIRMED.** `decrement_inventory_stock` subtracts with no guard and there is no
check constraint on `current_stock`.

**A11 — double booking. CONFIRMED.** `appointments` has no unique, exclusion or check constraint at all.

**A12 — orphan auth users. CONFIRMED.** 16 auth users, 11 `@dummy.local`, 3 with neither profile nor role.

**A13 — invoices without patient_id. CONFIRMED as fact (67 of 95) and I agree it is INTENTIONAL**
legacy payer-entity billing. No change; I will only exclude these from patient-scoped reconciliation.

**A14 — old P1s. PARTIALLY CONFIRMED.** The billing detail route
(`/billing/$invoiceId`) admits 10 roles including `receptionist` at `read` module access, while
`src/lib/billing-permissions.ts` grants receptionist edit *and* payment rights — so the UI/route/RLS triangle
is inconsistent rather than simply over-permissive; needs a single decision on what receptionist may do.
Timezone: I found no `toISOString().split('T')` style bug in the appointment components I read; this needs a
live click-test near midnight rather than a code claim. **Unverified — I will not assert it.**

### Drift / duplication / performance

**A15 — CONFIRMED.** Both `profiles_public` and `public_profiles` exist. Consolidate (ties into A7).
**A16 — CONFIRMED.** `touch_updated_at` (3 tables) and `update_updated_at_column` (23 tables) coexist. Cosmetic.
**A17 — CONFIRMED.** `has_permission` exists with 3-arg and 4-arg signatures.
**A18 — CONFIRMED.** `BulkImportDialog.tsx` and `InventoryImportDialog.tsx` both `split(',')` — a quoted
field containing a comma corrupts silently. `csv-parser.ts` is the tab-separated OnyxCeph reader; keep it.
**A19 — CONFIRMED and worse:** the repo's own linter reports **257** uncapped selects.
**A20 — CONFIRMED, re-inventoried.** Unreferenced pages today: `ClientDashboard`, `CommandCenter`,
`DoctorDashboard`, `GlobalNetworkLegacy`, `GlobalNetworkRadial`, `PatientPortal`, `UserDashboard`.
(`InboxAll`/`InboxNext` are gone already; `PatientPortal` is referenced only from `RoleHome`, verify before delete.)
**A21 — CONFIRMED, exactly 32 unindexed FK columns**, including `patients.user_id`, `receipts.invoice_id`,
`inventory_transactions.item_id`, `plan_remarks.plan_id`, `expenses.invoice_id`, `communications.sender_id`.

### Issues your list missed

1. **`estimate`/invoice float drift is already in customer-facing documents** — the two invoices above render
   those digits on shared estimate links and print output today.
2. **`ppp_authed_or_admin_read` is granted to `public`** (not `authenticated`), so once the bucket is private the
   policy still evaluates for anon; harmless but should be tightened in the same pass.
3. **`branding_object_read` and `branding bucket public read` are duplicate policies** on the same bucket.
4. **No `size`/MIME limit on `case-files` either** — the private bucket accepts unbounded uploads from staff.
5. **`product-images` and `branding` allow any authenticated user to write/delete `product-images`** (no role check).
6. **Cron job 66 embeds a task key in the job command**, visible to anyone who can read `cron.job`.
7. **`AdminExports` exports `profiles` including `password_hint`** into a downloadable ZIP.

## Part B — lexicon and bulk import/export

**B1 — kb_lexicon upgrade.** Current table has `category text`, `spoken_variants text[]`, `active`, RLS
admin-manage + role-scoped read, no uniqueness on `term`. Work: unique index on `lower(term)`;
`category` → `categories text[]` (migrate existing single values, keep old column for one release);
manager UI gets search, category filter, inline edit, confirm-delete, pagination, duplicate warning;
CSV import/export with pipe-separated multi-values, preview-before-write, Merge / Add-only / Replace-all
(typed confirmation on Replace), chunked writes, per-row errors. `ai-brain.server.ts` changes only where it
reads `category` → `categories`.

**B2 — bulk import/export survey (to be completed as the first task of this wave, table format:
module | import | export | parser | gaps | worth adding).** Confirmed today: `AdminExports` is the only
full-backup UI (JSON-per-table ZIP + manifest + README, 40+ tables, restore via `backupRestore`), plus
`BulkImportDialog` (general), `InventoryImportDialog`, `csv-parser.ts` (OnyxCeph), `catalog-xlsx.ts`,
`exporters.ts`, `ExportMenu`. Missing import and/or export: clinical codes, CRM entities, users+roles+
assignments (must be atomic), appointments, kb documents/tags, notification/email templates, consent
templates, presets. All general CSV surfaces move onto the single RFC-4180 parser from A18.

**B3 — backup, restore, export, financial integrity.**
Verified: `backup-restore.server.ts` is admin-only, ~60-table allow-list, modes merge/replace/duplicate,
blocks replace on profiles/user_roles/audit_logs/edit_history/assets, writes an audit row. A matching
**export UI does exist** (`/admin/exports`) and both export and restore are reachable there.
Your four flaws — **all four confirmed**: (i) replace deletes then batch-inserts with no transaction or
rollback; (ii) no FK dependency ordering; (iii) storage objects are explicitly *not* included (only a URL
manifest) while 172 `assets` rows and the case-files objects are the actual clinical content; (iv) the ZIP has
a `manifest.json` but no schema version or checksum, so an old export can be replayed into a changed schema.

Three-layer model:
- **L1 platform (you, minutes, paid):** project is on the **Tiny** instance, Lovable-managed. PITR is a paid
  add-on and is *not* something I can read as enabled from here — treat it as OFF until Cloud shows otherwise.
  This is your only real disaster recovery. Everything else below is convenience.
- **L2 scheduled logical export (me, ~1 day):** cron → server route → DB dump + storage object copy to an
  off-platform destination you choose, with manifest (timestamp, schema hash, row counts, checksum).
- **L3 app Excel export (me, ~1-1.5 days):** module-wise, entity-wise (organisation / clinic / patient), and
  all-in-one workbook. The patient-wise slice doubles as the DPDP portability export.

Safe restore: staging-schema import → validate → swap; documented dependency order; dry-run diff
(insert/update/delete counts per table); restore-drill mode against a scratch schema; destructive-mode
warning naming every table and row count to be destroyed.

Financial integrity (sequenced **after** A8): invoice immutability once issued/paid (today
`canEditInvoice` allows admin/accounts/receptionist to edit any invoice regardless of status — that is what
lets a paid invoice be edited) with credit notes for corrections; month-end period lock with audit-logged
admin unlock; nightly reconciliation panel (receipts sum vs paid, balance identity, paid-with-balance,
number uniqueness + gap-free per series, orphan receipts, FX consistency between `invoices_freeze_fx` and
`receipts_inherit_fx`, and a scale check that no money column holds >2 decimals);
accountant export: daybook, invoice register, receipts register, GST fields, for a chosen date range.

## Part C — DPDP Act 2023 map (HIPAA out)

`HipaaShareAdvisory.tsx` is the only HIPAA artefact and is rendered on `ReportView` and `JourneyView`
(the copy also mentions DPDPA already). Rename to `ShareConfidentialityNotice` with DPDP framing
(purpose, who is showing it, grievance contact) — no behaviour change.
Build list: (1) separate **data-processing consent** from treatment consent in the consent module
(purpose, granular toggles, withdrawal, versioned text, timestamp + IP);
(2) data-principal rights — portability is L3 patient export; correction exists partly via portal; **erasure has
no flow at all** — design soft-delete + audit-retained hard-erase for clinical vs CRM;
(3) retention per class (clinical = statutory keep; CRM; logs; voice notes already purged by cron) with
enforcement jobs; (4) breach detection — `share_link_views` and `audit_logs` exist; add failed-PIN attempts
(from A3), anon upload rejections, and admin alerting; (5) privacy notice + grievance officer contact on
portal, share links and signup; (6) A1/A2/A3/A4 all double as DPDP safeguards.

## Part D — blast radius (per fix)

- **Bucket flip (A1):** touches companion photo rendering, aligner-confirm uploads, patient portal.
  Done wrong = broken images on anonymous links. Reversible instantly by flipping `public` back.
  Backfill only writes `storage_path`/normalises URLs; original `file_url` preserved.
- **Upload gating (A2):** touches the companion upload flow only. Wrong = patient cannot upload. Ship the
  server function *before* narrowing the policy so the two never overlap.
- **Rate limiting (A3):** wrong thresholds lock out legitimate patients; per-endpoint flag to disable.
- **profiles view (A7):** widens read of display names only; no write path changes.
- **Money scale (A8):** rewrites values in place — take an export first. Affects totals, GST, receipts,
  exports, shared estimates. Reversible only from that export, so it ships alone.
- **Constraints (A10, A11):** can reject writes that used to succeed. Ship as `warn` first where possible.
- **Indexes (A21), search_path (A5), duplicate views/triggers (A15/A16):** no user-visible behaviour.
- **Orphan deletion (A20):** verify `RoleHome`'s `PatientPortal` reference first.

## Part E — decisions I need from you

1. **Bucket order + already-shared photo links.** (a) Keep `patient-portal-photos`, flip it private and sign
   through the generalised resolver — least movement; (b) migrate objects into `case-files` and retire the
   bucket — one resolver forever, but a copy step; (c) leave public. **I recommend (a)**, then revisit (b) later.
   Note: any raw public photo URL already pasted into an email/WhatsApp stops working on flip — acceptable?
2. **password_hint:** (a) drop the column and the UI entirely (recommended); (b) keep for dummy users only;
   (c) leave. Also: should `AdminExports` stop exporting `profiles` secrets regardless?
3. **PIN lockout:** (a) 5 tries / 15 min per token+IP (recommended), message "too many attempts, try again in
   15 minutes"; (b) 10 / 15 min; (c) 5 with escalating backoff. Who can clear a lockout — admin only?
4. **Stale email:** (a) discard the 10 DLQ messages (recommended — May-era, domain wrong);
   (b) rewrite sender and resend; (c) resend only those newer than a cutoff you name.
5. **Staff-name visibility:** (a) all authenticated users see display names of internal staff (recommended);
   (b) only clinical + coordination roles; (c) admin only (status quo).
6. **Invoice numbering:** (a) keep global uniqueness (current, recommended); (b) unique per prefix+year with
   gap-free sequences enforced. Do you need gap-free for GST?
7. **Double booking:** (a) warn only; (b) hard block per provider with an admin override (recommended);
   (c) hard block, no override.
8. **Dummy users (11):** (a) delete all 11 (recommended if none are used to log in); (b) complete
   profile+role for the 3 orphans and delete the rest.
9. **Email domain:** confirm the final sender is `info.inkd.snaponbraces.com` and that you will finish this in
   the destination workspace — I will wire cron + templates now and leave sending to you.
10. **Money fix approach:** (a) round existing values to 2dp and enforce scale (recommended);
    (b) enforce scale on new writes only and leave history as-is.
11. **Retention periods (yours to set):** clinical records, CRM, audit logs, voice notes, backups.
12. **Backups:** destination for L2, retention count, and do you want me to also request PITR from Cloud?
13. **Month-end close:** who may unlock a locked period, and how many days after month end does it lock?
14. **Receptionist billing rights** (A14): view-only, or record payments too? Current code says both, route
    says read.
15. **product-images / branding:** stay public (recommended, they are marketing/brand assets)?

## Part F — sequence and launch gate

Each item ships and is verified alone. **DB** = database only, **C** = code, **B** = both.

1. `search_path` on the 4 email functions — **DB**. Check: email test send still works. Fail: queue errors.
2. 32 FK indexes + `patients.user_id` — **DB**. Check: patient page loads faster, nothing changes visually.
3. Consolidate `profiles_public`/`public_profiles` into one non-invoker view, repoint components — **B**.
   Check: log in as coordinator → assignment picker shows real names. Fail: "unknown" everywhere.
4. Email cron for `/lovable/email/queue/process` + DLQ decision — **B**. Check: Cloud → Emails shows a send.
5. Rate limiting on all 7 token/PIN endpoints — **C**. Check: 6th wrong PIN shows the wait message.
6. Bucket-aware resolvers + backfill `storage_path` (no flip yet) — **B**. Check: companion photo still renders.
7. Token-validated companion upload server function — **C**. Check: patient uploads from a share link; staff see it.
8. Narrow `ppp_patient_link_upload`, set bucket size/MIME limits, flip bucket private — **DB**.
   Check: the full anonymous-link checklist below. **Must not share a commit with 6 or 7.**
9. `password_hint` removal — **B**. Check: Team page saves without it.
10. Shared RFC-4180 CSV parser + migrate the two comma-splitters — **C**. Check: import a CSV with a quoted comma.
11. kb_lexicon: uniqueness, `categories[]`, full CRUD, CSV round-trip — **B**.
12. Money scale + rounding + reconciliation of existing rows — **B**, **alone, after a full export**.
    Check: the two known invoices show 110.60 / 39.90 everywhere including the shared estimate.
13. Negative-stock guard; appointment double-booking rule — **DB**, separate commits.
14. Restore safety (staging + dependency order + dry run + drill) — **C**.
15. Storage in backups (L2) + manifest/checksum — **C**.
16. Invoice immutability + period lock + nightly reconciliation panel — **B**, after 12.
17. DPDP pass: rename advisory, privacy notice + grievance surfaces, processing consent, erasure flow,
    retention jobs — **B**.
18. Dead-page cleanup; duplicate triggers; `has_permission` signature consolidation — **C**/**DB**.
19. Query caps on hot paths, incrementally — **C**.
20. Bulk import/export program (B2) — **C**, module by module.

**Role verification matrix** (13 roles × 5-8 checks) to be produced as a checklist artefact in the first wave:
per role — login → role home renders → 2-3 core module actions → one cross-module chip navigation →
one share or export → one thing they must NOT see returns the no-access screen (not a crash, not a redirect loop).

**GO / NO-GO launch checklist (all must be green):**
platform backup/PITR decided; money values clean; email sending verified end-to-end; rate limits live;
bucket private with resolvers working; upload gating live; profiles names visible to staff; restore drill passed
on a scratch schema; reconciliation panel green; role matrix fully passed; privacy notice + grievance contact
live; and the **anonymous-link checklist**: with a valid link and no login a visitor can (a) open
plan/journey/phase/report and see media, (b) see companion photos, (c) upload a companion photo that staff
then see in-app. **No proposal here forces a login on those three flows** — the gating happens server-side
against the share token, exactly as today.

## Intentional — do not change

- `patient_id` is the universal project key across DB, events, RLS and payloads.
- 67 invoices without `patient_id` — legacy payer-entity billing; correct.
- `csv-parser.ts` staying tab-separated — it is the OnyxCeph reader.
- Anonymous, login-free share links for plan/phase/journey/report/companion, with optional PIN.
- `branding` bucket public — the login screen has no session.
- `_authenticated` / `_shell` route gating with `ssr:false` on the protected subtree.
- Roles in a separate `user_roles` table with `has_role`/`can_access_patient` security-definer helpers.
- Lovable email infrastructure only (Resend removed deliberately).
- Frozen FX snapshots (`invoices_freeze_fx`, `receipts_inherit_fx`) so historical totals never drift.
- DD/MM/YYYY HH:mm formatting and "Project" as the user-facing word for patient/case.
