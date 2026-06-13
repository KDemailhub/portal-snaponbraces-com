## Problem

1. **Download/Upload fails** with "Could not load SheetJS from CDN" — the app fetches `xlsx.full.min.js` from `cdn.jsdelivr.net` at runtime. The preview's CSP / network sandbox is blocking that script, so both export and import are dead.
2. Today only ICD-10 / CDT / Services / Consent live in `/admin/catalog`. **Fees, Inventory items, Expense items, Request types, Tags, Procedure↔Service links** are managed in scattered preset screens with no bulk path. The user wants one cohesive bulk surface — without adding new sidebar entries — that also understands cross-module links.

## Fix Plan

### 1. Kill the CDN dependency (root cause of the screenshot)
- Add `xlsx` (SheetJS Community, `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`) as a real npm dependency.
- Replace `loadSheetJs()` in `src/lib/exporters.ts` and `src/lib/catalog-xlsx.ts` with a static `import * as XLSX from 'xlsx'`. No more `<script>` injection, no CSP issues, works offline.
- Same change fixes the existing `ExportMenu → Excel (.xlsx)` everywhere (BillingList, Patients, etc.), which has the identical CDN bug.

### 2. One unified "Catalogs" workspace — no new nav
Rename `/admin/catalog` → **Admin → Catalogs (Bulk I/O)** (already reachable from Admin menu). Restructure the page as a tabbed workbench so every bulkable entity lives in one place:

| Tab | Source table | Key | Cross-links surfaced |
|---|---|---|---|
| Findings (ICD-10) | `presets type=icd10` | `code` | usage count in `patient_findings` |
| Procedures (CDT) | `presets type=procedure` | `code` | linked services, default fee |
| Services | `presets type=service` | `code` | linked procedure code, default fee |
| Fees / Price list | `presets type=fee` (or `unit_price` on service/procedure) | `code` | which procedure/service it prices |
| Inventory items | `presets type=item` | `code` | vendor, default lot type |
| Expense items | `presets type=expense_item` | `code` | default category |
| Request types | `presets type=request_type` | `code` | default assignee role |
| Tags | `presets type=tag` | `name` | scope (case/patient/job) |
| Consent templates | `consent_templates` | `name` | placeholders used |

All tabs share one workbook download/upload — each tab = one sheet — so a single XLSX round-trip can update every catalog at once. This matches the "industry standard" pattern (Practice-Web / Dentrix / Open Dental all ship one workbook).

### 3. Bulk update price flow (the explicit ask)
- "Download current" → workbook with live values, including a `unit_price` column on Procedures, Services, Fees, Inventory.
- User edits prices in Excel/Sheets.
- "Upload XLSX" → dry-run preview grouped per sheet:
  - **New** (green) — auto-applied
  - **Changed** (amber) — diff shown column-by-column, default = Replace
  - **Unchanged** (grey) — skipped
  - **Conflict / duplicate** (red) — per-row Keep / Replace / Skip, plus "Apply to all in group"
- Bulk actions: *Replace all changed prices*, *Skip all renames*, *Reject all consent body changes*.
- Apply step writes via the existing `applyImport` path; price changes also append an `audit_log` row (`source: 'bulk_catalog_import'`).

### 4. Interlink integrity (avoid silent breakage)
Before write, the preview validator runs:
- Procedure → Service link: if a procedure row references a `service_code` that doesn't exist in the upload or DB, flag **invalid link**.
- Fee → Procedure/Service: same check.
- Specialty group: must be one of the 10 enum values (`SPECIALTY_CODES`).
- Inventory item → vendor / lot type: warns if vendor not in `vendors`.
- Tag scope: must be in `('case','patient','job','plan')`.
- Active=FALSE on a code that's referenced by an open record → soft warn, not block.

Invalid rows are listed in a "Cannot import" panel; the rest still apply.

### 5. Deduplication
- Key column per sheet is fixed (column header `code`, or `name` for tags/consents).
- On import, rows duplicated within the same sheet are merged with "last wins" + a warning row in the preview.
- A new "Find duplicates in DB" button runs server-side `SELECT code, count(*) FROM presets WHERE type=$1 GROUP BY code HAVING count(*) > 1` per tab and offers Merge / Delete-extra.

### 6. Discoverability without new nav
- Add a **"Bulk edit"** button on each existing preset list (Procedures, Services, Fees, Tags, Expense items, Request types, Inventory) that deep-links to `/admin/catalog?tab=<entity>`. No new sidebar item, but every editor has a one-click jump to bulk mode.
- Same button on Consent Forms page.

### 7. Files touched
- `package.json` — add `xlsx`.
- `src/lib/exporters.ts`, `src/lib/catalog-xlsx.ts` — static import, remove CDN loader.
- `src/pages/AdminCatalogIO.tsx` — tabs, multi-entity workbook, interlink validator, dedupe panel.
- New `src/lib/catalog-interlinks.ts` — link/validation rules.
- Small "Bulk edit" link in `PresetForms.tsx`, `ConsentForms.tsx`.
- No DB migration required; no edge function changes; no new RLS.

## Out of scope (call out)
- Building a separate "Pricing module" — handled inside the Procedures/Services/Fees tabs of the unified workbench.
- Versioning of price lists (effective-dated pricing) — flag as a Phase 2 if you want price history; current plan overwrites with audit log only.

Confirm and I'll implement.