## Why your downloaded Excel was empty for Fees / Items / Expenses / Tags / Request types

I queried the live database. Two problems are causing the mismatch:

**1. The exporter looks at the wrong column.** The bulk-catalog exporter filters `presets.type IN ('fee','item','expense_item','request_type','tag')`. But everything you create through Presets in the app is actually stored as `type='case'` (a legacy bucket) with the real discriminator on `category`. Example of what's actually in your DB right now:

```text
type='case'    category='fee'           36 rows
type='case'    category='item'          40 rows
type='case'    category='request_type'  20 rows
type='case'    category='tag'            1 row
type='case'    category='tax'           28 rows
type='case'    category='discount'      24 rows
type='case'    category='plan_preset'   22 rows
type='case'    category='work_order'    44 rows
type='service' category='request_type'  22 rows
type='icd10'                           255 rows
type='procedure'                       323 rows
```

So the exporter returned 0 rows for every sheet except ICD10, Procedures and the small Services list. That's why the workbook looked "empty" vs the app.

**2. Three catalogs don't live in `presets` at all:**
- **Inventory items** → `inventory_items` table (4 rows)
- **Consent templates** → `consent_templates` table (currently 0)
- **Tags** → mostly a hard-coded constant in `src/lib/tag-presets.ts` (only 1 DB row)

The current sheet list also doesn't cover Taxes, Discounts, Plan Presets or Work-Order Presets — all of which are real catalog data the user maintains.

## Scope answer

This is not a clinical-only concern. **All workspace catalogs** should go through the same bulk lane: financial (fees, taxes, discounts), operations (request types, work orders, plan presets), inventory, expenses, tags, consents, clinical (ICD-10, procedures, services).

## Proposed approach — one catalog spine, one workbook, one door

### A. One canonical reader/writer ("Catalog Registry")
Create a single `src/lib/catalog-registry.ts` that owns, per catalog kind:

```text
kind            sheet name           source table        key       discriminator
─────────────── ──────────────────── ─────────────────── ───────── ─────────────────────
icd10           ICD10_Findings       presets             code      type='icd10'
procedure       CDT_Procedures       presets             code      type='procedure'
service         Services             presets             code      type='service'
request_type    Request_Types        presets             code      type='case' category='request_type'
work_order      Work_Order_Presets   presets             name      type='case' category='work_order'
plan_preset     Plan_Presets         presets             name      type='case' category='plan_preset'
fee             Fees                 presets             code      type='case' category='fee'
tax             Taxes                presets             code      type='case' category='tax'
discount        Discounts            presets             code      type='case' category='discount'
expense_item    Expense_Items        presets             code      type='case' category='expense_item'
item            Inventory_Items      inventory_items     code      —
consent         Consent_Templates    consent_templates   name      —
tag             Tags                 presets             name      type='case' category='tag'
```

Every export, import, validate, conflict-detect, audit-log call goes through this registry. **Single source of truth** — adding a future catalog means adding one entry.

This kills the type-vs-category bug and the "service is in two places" confusion in one place.

### B. Download → edit → upload loop (works for every kind)
1. **Download current** writes a workbook where every sheet is populated from the registry's read function, so it always corroborates with what the app shows.
2. **Download blank template** writes the same sheet skeletons with headers + a `_README` only.
3. **Upload XLSX** runs a dry-run preview: New / Update / Unchanged / Conflict / Invalid counts per sheet. Per-row Keep / Replace / Skip plus bulk actions.
4. **Apply** runs row-by-row through the registry's writer. Each write produces an `audit_logs` row with `source: 'bulk_catalog_import'` and before/after JSON.
5. **Conflict / merge rules** (consistent across every sheet):
   - Match by the registry's `key`. Existing row → default action **Replace** (flippable to Keep / Skip).
   - Duplicate rows inside the same upload sheet → last row wins, warning surfaced.
   - Empty cells = "do not touch this column" (so partial updates work without nulling fields).
   - Invalid foreign references (`linked_code`, unknown `specialty_group`, bad tag `scope`, unknown inventory category) → marked **Invalid**, listed but not applied.
   - `active=false` on a code referenced by an open invoice / procedure / job → warning, not block; row still applies.

### C. Individual edits stay live, downloads stay fresh
- Inline edits in Presets / Consent Forms / Inventory continue to write directly to their source tables exactly as today — nothing changes for the single-row UX.
- Because the download always reads live from the registry, **next download = current state**. There is no "snapshot" to drift out of sync.
- Each preset list page (Procedures, Services, Fees, Taxes, Discounts, Request Types, Work Orders, Plan Presets, Inventory, Expense Items, Tags, Consent Forms) keeps its existing **"Bulk edit (Excel)"** button, deep-linking to `/admin/catalog?tab=<kind>` with the matching reference card pre-opened.

### D. Roles, permissions, safety
- `/admin/catalog` route + every export/import button gated on `isAdmin` (already today).
- The registry never touches `auth.*` schemas or RLS — pure DML through existing tables, so policies remain authoritative.
- `audit_logs` row per write (`actor`, `before`, `after`, `source`) keeps a forensic trail and powers "undo last import" later.
- Active-toggle off is a warning, not a hard delete — no destructive surprises.
- Atomicity: row-level commits with full error report. (True transactional all-or-nothing would need an edge function — call out as Phase B; ship row-level first.)

### E. Navigation: one door, no duplicates
The Sidebar already groups Admin into sub-labels. To remove confusion between Presets and Clinical Catalog:
- **Presets** stays as the place to edit individual rows.
- **Clinical Catalog** is renamed to **Catalog I/O (Bulk Excel)** and explicitly described as "Download / Edit / Upload — the same data Presets edits one row at a time."
- Both sit in the same `Catalogs & Templates` sub-group with cross-links so the relationship is visible. No new sidebar items; no functionality moved.

## What this prevents
- **Duplication / drift** — one registry means there is no second list of "catalogs the exporter knows about" that can fall behind.
- **Missing data** — every catalog kind the app uses is in the workbook, so the file the user downloads truly mirrors the app.
- **Silent corruption** — empty-cell = no-change, plus invalid-row reporting, plus per-row audit log = nothing rewrites unexpectedly.
- **Permission leakage** — single admin-gated route + writes through existing RLS-backed tables.
- **Future creep** — adding a new catalog later is one registry entry, not seven file edits.

## Out of scope (call out)
- Versioned / effective-dated price history.
- A separate Pricing module.
- Cross-workspace catalog templates.
- Transactional all-or-nothing imports (row-level + full report ships first).
- Bulk editing transactional data (invoices, receipts, procedure_records, expense *entries* — those are records, not catalog).

## Files that will change

- `src/lib/catalog-registry.ts` — **new**, single source of truth (read fn, write fn, key, validators per kind).
- `src/lib/catalog-xlsx.ts` — rewritten to delegate every sheet to the registry.
- `src/pages/AdminCatalogIO.tsx` — tabs generated from the registry; reference card per tab; conflict UI unchanged.
- `src/pages/PresetForms.tsx`, `src/pages/ConsentForms.tsx`, `src/pages/Inventory.tsx`, `src/pages/ExpensesList.tsx` — add/keep "Bulk edit (Excel)" deep-link buttons.
- `src/components/Sidebar.tsx` — rename "Clinical Catalog" → "Catalog I/O (Bulk Excel)", keep grouping.
- `src/lib/audit.ts` — already exists; reused.

No DB migration. No edge function. No RLS change. No new routes.

Confirm and I'll implement.
