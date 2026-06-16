## Why this plan

Right now the Catalogue page is functionally complete (export / import / unresolved / dedupe / seed all work and realtime invalidation already fires when any preset, inventory item, consent, or BOM line changes anywhere in the app). The problem is **UX, not wiring** — clicking a tab only shows a "Sheet reference" card with column names, not the actual rows. So it *looks* like the tabs are dead and the items "aren't in presets". They are — they're just not surfaced inline.

This plan is purely presentation: no schema change, no new module, no new permissions, no rewiring. It makes the existing plumbing legible.

## What changes

### 1. Each catalogue tab gets a live list (not just a sheet reference)
For every kind tab (Findings, Procedures, Services, Fees, Inventory, Expenses, Request types, Tags, Consents, Procedure BOM, Taxes, Discounts, Work orders, Plan presets):

- Top of tab: existing Sheet reference card (kept, collapsed by default).
- Below it: a paginated list of the actual rows the registry reads, with:
  - code · name · category · active toggle · row-level "Edit" button that deep-links to the single-row editor (`/preset-forms?kind=…&id=…`, `/inventory?id=…`, `/consent-forms?id=…`, or opens the BOM dialog for procedures).
  - Search box (client-side, since we already cap to 1000-10000 rows per kind).
  - "Add new" button → opens the same single-row editor in create mode.
  - "Download this sheet only" + "Upload only this sheet" buttons (already supported by the registry — we just expose them per-tab).

This makes it obvious that the tabs are *views over the same DB tables* the rest of the app writes to.

### 2. "Where is this used?" mini-panel on every tab
A small read-only card under the tab header that lists the modules this kind feeds. Pulled from a static map (no query):

```
Procedures   → Treatment plans · Procedure execution · Billing lines · BOM (auto-deduct inventory)
Inventory    → Procedure BOM · Stock dashboard · Low-stock alerts · Vendor orders
Services     → Case requests · Lab work orders · Billing rollup
Fees         → Invoice line defaults
Request types → Case submission · Production routing
Consents     → Plan signing flow · Patient portal
Tags         → Patient/Case/Job/Plan filters
…
```

So users see in one glance "what depends on this row".

### 3. "How Catalogue works" help banner (dismissable, sticky-dismissed per user)
One short block at the top of the page:

> Catalogue is the single place to bulk-manage everything that other modules pick from: clinical codes, fees, inventory, request types, consents, and the links between procedures and the inventory they consume (BOM).
>
> • **Every tab below is a live view of the same database the app uses.** Edits made in PresetForms, Inventory, Consent Forms, or the BOM dialog show up here immediately, and edits made here show up there immediately.
> • **To map a new item to a procedure**, open the Procedures tab → click *Map BOM* on the procedure row → pick the inventory items and quantities consumed per procedure. The procedure will then auto-deduct stock when marked completed.
> • **To find gaps** (procedures without BOM, orphan items, services missing a procedure link, etc.) open the *Unresolved* tab and click *Fix* on any row.

### 4. Procedures tab gets a "Map BOM" column
Already half-built — `ProcedureBOMDialog` exists and is reachable from PresetForms. We surface the same dialog directly from the Procedures row in Catalogue, with a badge showing the current line count. This is the single answer to *"how do I map a new item to a procedure?"*.

### 5. Inventory tab gets a "Used by" column
For each inventory item, show the count of procedures whose `mappings.bom` references it (computed from the procedures already loaded for the Procedures tab — no extra query). Click → opens a small popover listing those procedures with deep-links. This kills the confusion of *"items aren't mapped to anything"*.

### 6. Sidebar entry rename + short description
Sidebar already says `Catalogue (Bulk I/O)`. We change the tooltip / subtitle to `One place for every list the app picks from — inventory, procedures, fees, consents, BOM` so the purpose is obvious before opening.

### 7. Confirmation toast already wired
`presets-cache-invalidate` realtime channel is already bound in `preset-catalog.ts` and in `AdminCatalogIO` (see the `admin-catalog-presets` channel). We add a one-line toast on the Catalogue page — *"Catalogue refreshed — change detected from elsewhere"* — when a postgres_changes event fires while the page is open. This makes the cross-module sync visible.

## What does NOT change

- No DB migration, no edge function, no RLS, no role/permission change.
- Single-row editors (`PresetForms`, `Inventory`, `ConsentForms`, `ProcedureBOMDialog`) stay the source of truth for create/edit/delete.
- The XLSX round-trip logic stays exactly as it is — we just expose per-sheet download/upload buttons.
- The Unresolved panel stays as built.

## Files touched

- `src/pages/AdminCatalogIO.tsx` — add per-tab list view, help banner, per-sheet I/O buttons, "Where used" panel, change-detected toast.
- `src/pages/admin/CatalogueTabList.tsx` *(new)* — generic list component fed by the registry; one renderer for all tabs.
- `src/lib/nav-catalogue.ts` *(new, tiny)* — static "where used" map and deep-link builder.
- `src/components/Sidebar.tsx` — tooltip/subtitle tweak.

No tests need to change; existing BOM round-trip test still covers the registry path.

## Out of scope

- Inline editing in the list (still routes to existing editors — keeps validation in one place).
- A separate per-kind permission (stays under `admin.full`).
- Renaming the underlying tables or files.