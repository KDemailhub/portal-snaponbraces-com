# Option A — One Unified Catalogue, Zero Gaps

## Goal

Make `/admin/catalog` the **only** place anyone manages reference data (presets, inventory items, consent templates, BOM, fees, tags, ICD-10, services, request types, work orders, expense items, plan presets). Every other module reads from it, every add/edit/delete from anywhere flows back into it, and any missing cross-link surfaces as an **Unresolved** item the admin can fix in one click.

No duplicate UI. No drift between Catalogue and Preset Forms. No silent gaps.

## 1. Collapse Preset Forms into Catalogue (UI)

- **Remove** "Preset Forms" sidebar entry.
- `/preset-forms` and `/preset-forms?tab=…` → `<Navigate>` to `/admin/catalog?tab=…` (preserves bookmarks, deep-links from BOM dialog, file tagger, invoice line picker, etc.).
- Catalogue tabs (already built) become the only surface. Each tab has:
  - Live searchable list (already built).
  - **Add new** button → opens `CatalogueEditSheet` (right-side sheet, already built) in create mode.
  - **Edit** on each row → same sheet in edit mode.
  - **Delete** with soft-delete + "where used" warning (see §4).
  - **Full editor** link removed (no longer needed).
- Side-sheet is the single editor for every kind. Existing per-kind forms in `PresetForms.tsx` are extracted into `src/components/catalogue/forms/<Kind>Form.tsx` so the sheet doesn't load the whole page shell (fixes the "few seconds later shows old screen" flash you reported).

## 2. Single source of truth (data)

No schema change. Catalogue already reads/writes the same three tables every other module uses:

| Kind | Table | Writers today |
|------|-------|---------------|
| procedure, service, icd10, fee, tax, discount, request_type, work_order, plan_preset, expense_item, tag | `presets` (filtered by `type`) | Catalogue, PresetForms, inline "+ New" in file tagger, BOM dialog, invoice line picker, plan editor |
| item | `inventory_items` | Catalogue, Inventory page |
| consent | `consent_templates` | Catalogue, ConsentForms page |
| procedure_bom | `presets.mappings.bom` (JSON on procedure rows) | BOM dialog from Procedure execution + Catalogue |

After the merge, **all** writers go through the same sheet component or the same service helpers, so validation lives in one place.

## 3. Cross-wiring map (what depends on what)

The Unresolved tab will check every one of these and list gaps:

```text
procedure ──uses──► icd10        (presets.mappings.diagnosis_codes)
procedure ──uses──► consent      (presets.mappings.consent_template_id)
procedure ──uses──► item × qty   (presets.mappings.bom[])
procedure ──priced by──► fee     (presets.mappings.fee_id)
service   ──priced by──► fee
service   ──taxed by──► tax
plan_preset ──contains──► procedure/service rows
request_type ──maps to──► work_order template
expense_item ──categorised by──► tag
invoice line ──references──► procedure | service | fee | tax | discount
production_job ──spawned by──► procedure | work_order
clinical_finding ──coded by──► icd10
inventory transaction ──consumes──► item (via BOM during procedure execution)
kanban card ──reflects──► work_order / production_job stage
notification ──fires on──► state changes above
```

## 4. Unresolved tab — the gap-catcher

The existing `CatalogueUnresolved.tsx` page is expanded to detect **every** missing cross-link and offer one-click fix. Each row: kind, what's missing, "Fix" button → opens the same `CatalogueEditSheet` pre-focused on the gap field.

Checks added:

1. **Procedure without BOM** — `presets.mappings.bom` empty or missing.
2. **Procedure without diagnosis code** — no ICD-10 mapping.
3. **Procedure without consent template** — no consent linked.
4. **Procedure without fee** — no fee_id mapping.
5. **Service without fee or tax** — pricing incomplete.
6. **BOM line referencing deleted/missing item** — orphaned `inventory_item_id`.
7. **ICD-10 not linked to any procedure** — orphan diagnosis.
8. **Inventory item with stock movement but no BOM use** — usable but unmapped.
9. **Expense item without tag** — uncategorised.
10. **Plan preset with rows pointing to deleted procedure/service** — broken plan.
11. **Request type without work_order template** — kanban will stall.
12. **Consent template never linked to a procedure** — orphan consent.
13. **Tag never used on any entity** — dead tag (warn only, not error).
14. **Fee/Tax/Discount never referenced by any service/procedure/invoice** — dead pricing (warn only).
15. **Invoice line referencing a soft-deleted preset** — historical drift (warn + suggest archive).

Each check is one SQL query; the Unresolved page runs them in parallel and groups by severity (Error / Warning).

## 5. Delete safety + dependency graph

Every delete in the sheet first runs a **where-used** check:

- Counts references across `presets.mappings`, `invoices.line_items`, `production_jobs`, `clinical_findings`, `expenses`, `plan_sections`, `case_request_items`.
- If references exist → block hard delete, offer **Archive** (`is_deleted=true`) and show the list of dependents with deep-links.
- If zero references → confirm + soft delete.

This guarantees no silent breakage of historical invoices, plans, or production jobs.

## 6. Realtime + module sync (already half-built, make explicit)

Catalogue already subscribes to `postgres_changes` on `presets`, `inventory_items`, `consent_templates`. We extend the same pattern so **every consumer** picks up changes within ~1s:

- Inventory page, Plan editor, Invoice editor, BOM dialog, File tagger, Clinical notes, Production job entry, Kanban — each gets a tiny `usePresetsLive(type)` hook (one shared subscription per type, ref-counted) so they all refresh when Catalogue edits a row.
- Bulk Excel import already triggers realtime row-by-row → consumers refresh automatically.

## 7. Add-from-anywhere stays, but normalised

Existing inline "+ New tag", "+ New item in BOM", "+ New fee in invoice" shortcuts are kept (they're faster than opening Catalogue mid-flow), but each one is rewired to mount the **same `CatalogueEditSheet`** component instead of its own ad-hoc form. One editor, one validation path, one realtime broadcast.

## 8. Permissions / RBAC

Catalogue management requires `catalog:manage` (admin + custom roles with the permission). The sheet hides Edit/Delete/Add buttons for users without it; the Catalogue tab itself remains visible read-only so clinic / production / accounts can browse the master list. Unresolved tab is admin-only.

## 9. Import / Export

- Bulk Excel export already streams from the same tables — no change.
- Bulk import keeps using `catalog-xlsx.ts` upserts; after the merge it's the only bulk-write path other than the sheet.
- Add a **"Re-run unresolved check"** button after every import so admins see new gaps the import introduced (e.g., a new procedure with no BOM).

## 10. Notifications + Kanban touchpoints

- New notification template seeded: `catalog.gap_detected` — daily digest to admins listing unresolved-error counts.
- Kanban work_order columns already key off `presets.type='work_order'`; after rename/delete the kanban subscription refreshes automatically via the shared `usePresetsLive` hook (§6).
- Production job creation already calls `case-conversion.ts` which reads procedure BOM — once BOM is filled in via Catalogue, future jobs auto-allocate inventory correctly. No code change needed there.

## Technical details

**Files to create**
- `src/components/catalogue/forms/{Tag,Procedure,Service,Icd10,Fee,Tax,Discount,ExpenseItem,PlanPreset,RequestType,WorkOrder}Form.tsx` — extracted from `PresetForms.tsx`, each ~80-150 lines.
- `src/hooks/usePresetsLive.ts` — shared ref-counted realtime subscription by `presets.type`.
- `src/lib/catalogue-dependencies.ts` — where-used lookup + unresolved checks (one function per check listed in §4).
- `src/components/catalogue/WhereUsedDialog.tsx` — shown before delete.

**Files to modify**
- `src/components/catalogue/CatalogueEditSheet.tsx` — replace `<PresetForms embed>` with the extracted per-kind form; eliminates the page-shell flash.
- `src/pages/admin/CatalogueTabList.tsx` — wire Delete → WhereUsedDialog; remove "Full editor" link.
- `src/pages/admin/CatalogueUnresolved.tsx` — add the 15 checks, group by severity, "Fix" deep-link to the sheet with the gap field focused.
- `src/pages/PresetForms.tsx` — reduce to a thin `<Navigate>` (or keep as fallback admin view behind a feature flag).
- `src/App.tsx` — add `/preset-forms*` redirect.
- `src/components/Sidebar.tsx` — remove "Preset Forms"; keep "Catalogue".
- `src/pages/Inventory.tsx`, `src/pages/PlanEditor.tsx`, `src/pages/Billing.tsx`, `src/components/inventory/ProcedureBOMDialog.tsx`, file tagger, invoice line picker — swap their local subscriptions for `usePresetsLive`.

**No DB / RLS / migration changes.** Same tables, same policies, same edge functions. Pure UI + data-access refactor.

## Rollout

1. Extract per-kind forms + ship `CatalogueEditSheet` rewrite (fixes the flash).
2. Add `usePresetsLive` and rewire consumers.
3. Add where-used + delete guard.
4. Expand Unresolved tab with the 15 checks.
5. Flip `/preset-forms` to redirect; remove sidebar entry.
6. Add `catalog.gap_detected` notification + admin digest.

Each step is independently shippable — nothing breaks if we stop after step 1.

## Open questions

1. **Dead tag / dead fee** (§4 checks 13–14) — show in Unresolved as warnings, or hide behind a "Show unused" toggle? Default: warnings, collapsible group.
2. **Permission name** — reuse existing `catalog:manage`, or split into `catalog:read` / `catalog:write`? Default: keep single `catalog:manage`; read is implicit for everyone.
3. **Keep `/preset-forms` as admin-only fallback** behind a feature flag for one release in case the sheet misses an edge case, or hard-redirect immediately? Default: hard redirect — the extracted forms are the same code.
