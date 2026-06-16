## Goal

Consolidate every preset-like artefact in the app — clinical (ICD-10, procedures, services), financial (fees, taxes, discounts), operational (request types, work orders, plan presets, expense items, tags), inventory items, consent templates, **and the Procedure→Inventory BOM links** — into one unified **Catalogue** surface with bulk import/export, an Unresolved panel for items that need cross-wiring, and confirmed end-to-end sync with single-row admin edits.

Most of the plumbing already exists (`src/lib/catalog-xlsx.ts` registry + `src/pages/AdminCatalogIO.tsx`). The plan finishes the consolidation: adds BOM as a first-class catalogue kind, surfaces an Unresolved view, renames the module to "Catalogue", and tightens the wiring so single-row CRUD on inventory / presets / consents shows up immediately in the bulk export (and vice-versa).

## What gets built

### 1. Rename "Clinical Catalog" → "Catalogue" everywhere
- Page title, sidebar entry, README sheet header, audit action prefix kept (`catalog.*`) to avoid breaking historical logs.
- Sidebar: `Catalogs & Templates › Catalogue (Bulk I/O)` (admin only — unchanged role gate).
- File rename is **not** done (keeps git churn low and avoids breaking `seed-clinical-catalog` edge function). Only display strings change.

### 2. Add Procedure_BOM as a catalogue kind
Currently BOM lives in `presets.mappings.bom` (jsonb array) and is editable only inline via `ProcedureBOMDialog`. The bulk catalogue ignores it, so admins cannot mass-edit material consumption.

New sheet **`Procedure_BOM`** with columns:
`__id, __delete, procedure_code, item_name, qty, notes, active`

- One row per (procedure, item) line — sheet expands the jsonb array so it's editable like any other table.
- Export reads every `type='procedure'` preset whose `mappings.bom` is non-empty, joins item names, and emits one row per line.
- Import rebuilds the array per procedure_code and writes back to `presets.mappings.bom`.
- Validation: `procedure_code` must exist in the Procedures sheet or DB; `item_name` must exist in Inventory_Items sheet or DB; `qty` numeric and > 0 (decimals allowed — sub-unit consumption stays supported).
- Delete: `__delete=TRUE` removes that one BOM line; if it was the last line on the procedure, `mappings.bom` is cleared (procedure stays).
- Stable identity: `__id` = `${procedure_preset_id}:${inventory_item_id}` (composite), so renames don't duplicate lines.

### 3. Unresolved panel (new tab in Catalogue page)
A single read-only view that surfaces rows needing admin attention. Each issue is a row with: kind, name/code, problem, **Fix** link (deep-links to the right editor — PresetForms, Inventory, or ProcedureBOMDialog).

Checks:
- **Procedures without BOM** — clinical procedures (`type='procedure'`, active) where `mappings.bom` is empty/missing → "No materials mapped".
- **BOM lines pointing at missing/inactive items** — orphan `inventory_item_id` references → "Item deleted, line will deduct nothing".
- **Inventory items never referenced** — not in any `mappings.bom` and not used by any active vendor order / lot → "Unused item".
- **Services without `linked_code`** — services that don't roll up to a procedure → "Not linked to a procedure".
- **Procedures without `unit_price`** — billable but no fee → "No default fee".
- **Procedures / ICD-10 missing `specialty_group`** — colour-coding broken.
- **Request types without a linked work-order preset** — case routing gap.
- **Consent templates with no `body_html`** — empty form.
- **Tags with invalid scope** — defensive (validator already catches on import, but legacy rows may exist).
- **Low-stock inventory** — `current_stock <= min_stock` (already flagged in sidebar; surfaced here too as it relates to wiring).

Counters per category at the top; filter chips; CSV export of the unresolved list for offline triage.

### 4. End-to-end wiring confirmation (no schema change)
The registry reads live tables, so single-row edits in `PresetForms`, `Inventory`, `ConsentForms`, and `ProcedureBOMDialog` already appear in the next export. We verify and document:

- After each single-row save in `PresetForms` / `Inventory` / `ProcedureBOMDialog`, the `presets-cache-invalidate` realtime channel already fires `invalidatePresetCache()` → next bulk export sees fresh data.
- Add a small toast on the Catalogue page that announces "Catalogue changed elsewhere — counters refreshed" when realtime fires while the page is open.
- Permission check: only `admin` reaches `/admin/catalog` (already enforced by route guard + `usePermissions().can('admin.full')`). BOM dialog, PresetForms and Inventory keep their existing gates (`admin.full` for write, `presets.read` / `inventory.read` for read).

### 5. Tests / lint
- Extend `scripts/lint-uncapped-queries.mjs` allow-list for the new BOM aggregation query (it pulls all procedures with non-null `mappings`, capped at 10k).
- Add a Vitest covering BOM round-trip: export → mutate one qty → import preview shows `conflict` → apply → DB updated.

## Out of scope (deferred)
- Renaming files (`AdminCatalogIO.tsx`, `seed-clinical-catalog`, `clinical-catalog.xlsx`) — display only.
- New permission resource. Catalogue stays under `admin.full`.
- A "Catalogue" landing dashboard separate from the existing tabs.

## Technical detail (for reviewers)

```text
src/lib/catalog-xlsx.ts
  + CATALOG_KINDS += 'procedure_bom'
  + CATALOG_REGISTRY.procedure_bom = {
      sheet: 'Procedure_BOM',
      keyCol: 'procedure_code',   // composite identity via __id
      table: 'presets',           // writes back to presets.mappings.bom
      cols: ['procedure_code','item_name','qty','notes','active'],
      toSheet / toPayload: expands and rebuilds the jsonb array
      validate: code+item resolvable, qty numeric>0
    }
  + readKind() handles 'procedure_bom' specially: pulls
    type='procedure' with mappings.bom not null, fans out to lines.
  + applyImport() groups bom rows by procedure_code, rebuilds the
    array, writes one UPDATE per procedure.

src/pages/AdminCatalogIO.tsx
  + tab 'unresolved' with Unresolved panel component
  + tab labels updated; page title 'Catalogue · Admin'
  + Procedure_BOM tab card

src/pages/admin/CatalogueUnresolved.tsx (new)
  - 8 parallel queries (Promise.all, capped) → categorised list
  - row-level Fix buttons deep-link via react-router

src/components/Sidebar.tsx
  - label 'Clinical Catalog (Bulk I/O)' → 'Catalogue (Bulk I/O)'

src/components/inventory/ProcedureBOMDialog.tsx
  - on save, toast: "Saved — visible in Catalogue export"
  - no functional change

docs/handoff.md, .lovable/plan.md
  - one paragraph each documenting the unified Catalogue

src/test/catalog-bom-roundtrip.test.ts (new)
```

No DB migration needed — `presets.mappings.bom` already exists and the trigger `auto_deduct_inventory_on_procedure` already honours decimals.
