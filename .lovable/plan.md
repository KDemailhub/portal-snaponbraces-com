# Unify Catalogue + Preset Forms

## The problem

Today you have two pages doing the same job:

- **Catalogue** (`/admin/catalog`) — bulk import/export, live row lists, "where used", BOM mapping, unresolved gaps.
- **Preset Forms** (`/preset-forms`) — single-row add/edit/delete for the same `presets` rows.

When you click "Edit" in Catalogue you get bounced to Preset Forms — a different layout, different tabs, no breadcrumb back. That's the friction you're seeing.

Both already write to the same tables (`presets`, `inventory_items`, `consent_templates`) and Catalogue already subscribes to realtime, so data sync is fine in both directions — but the UX makes it feel like two separate systems.

## The fix: one page, one mental model

Make **Catalogue** the only place to manage these rows. Preset Forms becomes an embedded editor inside Catalogue, not a separate route.

### 1. Catalogue page becomes the single home

`/admin/catalog` keeps its tab strip (Procedures, Services, ICD-10, Items, Tags, Fees, Taxes, Discounts, Expense Items, Plan Presets, Request Types, Work Orders, Consent, Procedure BOM, plus Bulk I/O and Unresolved).

Each tab shows the live list (already built) **plus** an inline "Add new" row at the top — same fields as Preset Forms, no navigation.

### 2. Edit opens a side-sheet, not a new page

Clicking **Edit** on any row opens a right-side sheet on top of Catalogue with the kind-specific form (reusing the existing form components from `PresetForms.tsx` — Tag form, Procedure form, Item form, Consent form, etc.). Save → sheet closes → list refreshes (realtime already handles this).

No more jumping to `/preset-forms?tab=tag`.

### 3. Preset Forms route is kept as a redirect

`/preset-forms` → 301-style redirect to `/admin/catalog?tab=<same>` so old bookmarks, sidebar entries, and deep-links from other modules still work. The sidebar entry "Preset Forms" is removed; only "Catalogue" remains.

### 4. Sync guarantee (already true, made explicit)

Both surfaces write to the same tables and Catalogue already subscribes to `postgres_changes` on `presets`, `inventory_items`, and `consent_templates`. After the merge there is only one writer surface, so:

- Add/edit/delete in Catalogue → list refreshes instantly, bulk export reflects it, Unresolved recomputes.
- Add/edit/delete from anywhere else in the app (e.g., inline "+ New tag" inside the file tagger, BOM dialog from Procedure execution) → Catalogue refreshes via realtime.
- Bulk import via Excel → realtime fires → list refreshes.

A short "How it stays in sync" note is added to the help banner.

### 5. Inline cross-wiring shortcuts

While we're consolidating, add the small bridges that today require leaving the page:

- **Procedures tab** — already has "Map BOM" button. Keep.
- **Items tab** — "Used by N procedures" badge; clicking it filters Procedures tab to those rows.
- **ICD-10 / Consent** — "Link to procedure" picker in the edit sheet writes back to `presets.mappings`.
- **Unresolved tab** — each row's "Fix" button opens the same side-sheet instead of routing away.

## Technical details

**Files modified**
- `src/pages/AdminCatalogIO.tsx` — add `CatalogueEditSheet` mount; route `editId` query param to open sheet.
- `src/pages/admin/CatalogueTabList.tsx` — Edit button calls `onEdit(row)` instead of `<Link>`; add inline "Add new" trigger that opens the sheet in create mode.
- `src/pages/PresetForms.tsx` — extract each kind's form into `src/components/catalogue/forms/<Kind>Form.tsx` (Tag, Procedure, Service, ICD10, Item, Fee, Tax, Discount, ExpenseItem, PlanPreset, RequestType, WorkOrder, Consent). The page itself becomes a thin redirect.
- `src/components/Sidebar.tsx` — remove "Preset Forms" entry; keep "Catalogue".
- `src/App.tsx` — `/preset-forms*` → `<Navigate to="/admin/catalog?tab=...">`.

**Files created**
- `src/components/catalogue/CatalogueEditSheet.tsx` — generic right-side sheet that loads the right form based on `kind`.
- `src/components/catalogue/forms/*.tsx` — one file per kind (moved out of PresetForms).

**No DB / RLS / migration changes.** Same tables, same policies, same realtime. Bulk I/O code unchanged.

## What stays the same

- All existing data, RLS, permissions, edge functions.
- The inline `+ New` shortcuts already present in other modules (file tagger, BOM dialog, invoice line picker) — they continue to write directly to `presets` and Catalogue picks up via realtime.
- Bulk import/export, Unresolved gap analysis, "Where used" panels.

## Open questions

1. Keep the **Bulk edit (Excel)** button visible inside each tab header (current), or move it to the page-level toolbar only? Suggest: page-level only, to reduce clutter once inline add/edit works.
2. Sidebar label — keep **Catalogue**, or rename to **Catalogue & Presets** for one release so users notice the merge? Suggest: keep "Catalogue" with a one-time tooltip "Preset Forms moved here".
