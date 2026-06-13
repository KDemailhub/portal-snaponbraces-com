
# Plan — Bulk catalog hardening + global backup/restore + desktop polish

Five focused workstreams. Each is self-contained so we can ship and verify in order without rework.

---

## 1. Excel round-trip becomes the source of truth (deletes, dedup, stable updates)

### How updates will work (simple version)
- Every row has a **stable internal `id`** in the DB (UUID). The Excel **`code`** (or **`name`** for things without code) is just the human key for matching.
- On upload we match each row by **key** (code first, name fallback) **inside its sheet's kind**:
  - Match found → **UPDATE the same DB row** (id stays the same, all linked references — fees, plan presets, work orders, billing line items — keep working).
  - No match → **INSERT** a new row.
- Renaming a code: edit the cell. We still match by **old code held in a new hidden column `__id`** that the export writes. So you can safely rename `D1110` → `D1110A` without creating a duplicate. If `__id` is blank (new row) we fall back to key matching.
- Price/description/active edits → in-place UPDATE, never a new row. Anything referencing it (invoices, plans, jobs) continues to point at the same id.

### Hard delete from Excel
- Add a new column `__delete` (TRUE/FALSE) to every sheet. Marking TRUE + uploading = **hard delete that row from the DB** (plus an audit log entry with the full prior JSON for rollback).
- Safety: before deleting, we check FK usage (invoices, plan_presets, procedure_records, etc.). If the row is in use you get a blocking preview message — either keep it, soft-deactivate (`active=false`), or force-delete with cascade-null where safe. No silent corruption.

### Duplicate cleanup (presets without code)
- Tags, Expense Items, Plan Presets, Work Order Presets, Request Types often have no `code`. We will:
  1. **Backfill a slug code** automatically (`slugify(name)`) for every existing row missing one — one-time migration, audit-logged.
  2. From then on every sheet has a real key column, so dedup works the same way as ICD/CDT.
- Duplicate detector: a new "Find duplicates" button on the Catalog I/O page scans all 13 kinds and lists rows sharing the same normalized `(kind, code|name)`. You pick a winner per group; losers get merged (FK references repointed to the winner) then hard-deleted. All audited.

### Conflict UX on upload
Existing preview dialog gains:
- per-row action `delete` (when `__delete=TRUE`)
- bulk **"Merge"** / **"Replace"** / **"Duplicate"** mode selector at the top:
  - Merge — only non-empty cells overwrite, keep DB fields you didn't include.
  - Replace — sheet is authoritative for that kind, empty cells clear the field.
  - Duplicate — never updates; always inserts new rows (suffix `-copy-N` on collisions).

---

## 2. Application-wide backup & restore (JSON + Excel)

Currently "exports" only covers a few business objects. We'll build one unified backup that covers **every user-writable table**.

### What it includes
A new admin page **`/admin/backup`** with a checkbox tree grouped by domain:
- Catalogs (the 13 kinds above)
- Patients & clinical (patients, clinical_findings, procedure_records, treatment_plans/options, plan_sections, phases, visits, dental_history, medical_history, clinical_notes, patient_notes, signed_consents, consent_drafts)
- Operations (case_requests, case_request_items, production_jobs/stages/batches, device_lots, vendor_orders, shipments, aligner_treatments/lots/changes/progress_photos)
- Scheduling (appointments, appointment_change_requests, availability_blocks, personal_blocks, booking_links/settings, booking_requests, provider_booking_settings/tokens)
- Billing (invoices, receipts, expenses, inventory_items, inventory_transactions)
- Communication (communications, notifications, notification_templates, email_templates, quick_captures, plan_remarks)
- People & access (profiles, user_roles, user_assignments, custom_roles, permissions, role_permissions, user_permission_overrides, settings_entities)
- Knowledge & tools (kb_documents, kb_chunks, kb_tags, tools, tool_assignments, visual_guides, report_presets)
- System (audit_logs, domain_events, entity_links, journeys, journey_steps, branding_settings, app_settings, app_feature_flags)
- "Datasets" checkbox at the top = select all.

### Format choice
- **JSON backup** — single `.json.gz` with `{ version, generated_at, tables: { table_name: [...rows] } }`. Lossless, includes JSONB exactly as stored. Used for disaster restore.
- **Excel backup** — one workbook with one sheet per table (truncated to first 10k rows per sheet with a footer note + a JSON sidecar link if exceeded). Used for inspection and edits.

### Restore
Same page → "Restore from backup". Upload `.json.gz` or `.xlsx`. You pick the mode globally and per table:
- **Merge** (default) — upsert by `id`, keep DB rows not in backup.
- **Replace** — for selected tables, truncate then insert (asks for typed confirmation; blocked on `auth.*` and system tables).
- **Duplicate** — strip `id`, insert as new rows (only useful for templates).
Every action goes through one server edge function `backup-restore` with admin-only RLS check, batched 500-row inserts, transactional per-table, and full audit log entries.

### Roles & permissions
- Visible only to `admin` (and any role with new permission `backup.manage`).
- The function uses service-role inside, but verifies the caller's JWT + `has_role(_,'admin')` before any write.
- Restore writes preserve original `created_by` if the user still exists, otherwise stamp the restorer.

---

## 3. Desktop UX: kebab the floating actions, reclaim empty space

### Floating actions → kebab
The lower-right cluster (Quick find, Snap QR, sparkle, +) becomes a **single 3-dot button** on `md+` screens, same as mobile. Click expands a vertical menu (same items, same order). Mobile behaviour unchanged. Implemented in `src/hooks/useFabRegistry.tsx` consumer + the FAB component — one prop `collapseOn="always"`.

### Empty-space pass (desktop only, ≥1280px)
- Patient detail (the screenshot you sent): widen the right "Findings · Plans" rail so it doesn't strand 30% blank space; tooth chart grid uses `auto-fit` for wider monitors; stats strip wraps to two rows under 1024px.
- Catalog I/O, Admin Exports, Permissions Matrix: switch from `max-w-5xl` to `max-w-7xl` and use a 12-col grid so cards fill horizontally.
- Sidebar sub-group headers get sticky positioning so long catalog lists stay scannable.
- Mobile (<768px): no layout change beyond what we already ship; verified by Playwright snapshot test at 375×812.

---

## 4. Wiring & integrity sweep (the "no gaps, no corruption" pass)

Run as a single pass after the changes above; each item is a 5-min check + targeted fix.

1. **Catalog ↔ consumers** — verify every `presets.id` reference in `procedure_records`, `case_request_items`, `treatment_plan_options`, `invoices.line_items`, `production_jobs.preset_id` resolves. Add a nightly `data-quality` check + admin badge.
2. **RBAC** — confirm new `backup.manage` permission seeded for `admin`; the 12 other roles get explicit deny. Re-run `scripts/lint-project-surfaces.mjs`.
3. **RLS** — new edge function `backup-restore` + `catalog-bulk-apply` both call `has_role` server-side. No client-side admin checks.
4. **Audit** — every bulk insert/update/delete writes one `audit_logs` row with before/after JSON and `source: 'bulk_catalog' | 'backup_restore'`.
5. **Realtime** — after a bulk apply, broadcast a `catalog:refresh` channel event so open Plan/Billing/Production tabs reload their preset caches without a hard refresh.
6. **Dedup linter** — add `scripts/lint-catalog-duplicates.mjs` run in CI; fails the build if duplicate `(kind, normalized_key)` rows exist.
7. **Soft-delete consistency** — every catalog read already filters `is_deleted=false`; we add the same to the three places currently missing it (Plan editor, Production job preset picker, Inventory transaction form).
8. **Mobile/desktop smoke** — Playwright runs Catalog I/O round-trip + Backup/Restore at 375 and 1440 widths.

---

## 5. Out of scope (call out so we don't drift)

- Versioned price history (kept as a future enhancement; current edits overwrite + audit only).
- Cross-workspace template marketplace.
- Per-row field-level diff UI (we show kind/code/name/status; full JSON diff lives in audit_logs).
- Restoring `auth.users` / Supabase storage objects — backup captures metadata only.

---

## Technical notes (for reference)

- **Files touched:** `src/lib/catalog-xlsx.ts` (delete + `__id` + `__delete` columns, slug backfill, dup detector), `src/pages/AdminCatalogIO.tsx` (mode selector, dup panel), new `src/pages/AdminBackup.tsx`, new `src/lib/backup.ts`, new edge functions `supabase/functions/backup-restore/`, `supabase/functions/catalog-bulk-apply/` (delete + cascade checks), `src/components/Sidebar.tsx` (add Backup under Data), `src/hooks/useFabRegistry.tsx` + FAB component (kebab on desktop), responsive tweaks in `PatientDetail.tsx`, `AdminCatalogIO.tsx`, `AdminExports.tsx`, `AdminPermissionsMatrix.tsx`, `index.css` grid helpers.
- **Migrations:** add permission row `backup.manage`; backfill slug codes for code-less presets (one-time); add partial unique index `(type, category, lower(code)) where code is not null and is_deleted=false` to prevent future duplicates.
- **No schema changes** to existing tables besides the index above and the permission seed.
- **Libraries:** continue using `xlsx`; add `pako` (already transitive) for `.gz` of the JSON backup.

---

Reply **"go"** to implement in this order: (1) catalog deletes+dedup, (2) backup/restore, (3) desktop FAB + spacing, (4) wiring sweep. Or tell me which slice to do first / drop.
