## Goal
Make the catalog bulk-edit loop genuinely usable in production, eliminate ledger refresh lag, simplify the Procedures & Ledger panel into one calm surface, and clean up Admin navigation clutter — all without breaking existing wiring or roles.

---

## 1. Bulk Catalog: Excel round-trip (how it will work for you)

Single entry point: **Admin → Clinical Catalog** (`/admin/catalog`). One XLSX workbook = every bulkable list. Tabs in the page are just filters/views; the workbook is shared.

**Workflow**
1. `Download current` → `clinical-catalog.xlsx` with one sheet per entity, populated with live data.
2. Edit in Excel/Sheets.
3. `Upload XLSX` → dry-run dialog shows New / Update / Unchanged / **Conflict** / **Invalid** counts. Per-row Keep / Replace / Skip, plus *Replace all conflicts / Keep all / Skip all*.
4. `Apply changes` → writes via existing `applyImport`. Errors per row surface in toast + console.

**Why download wasn't working (root cause)**
Earlier builds loaded SheetJS from a CDN that the preview CSP blocks. Already fixed in this branch (`xlsx` is a real dependency, static import). If a user still sees "Could not load SheetJS", they are on a stale tab — hard refresh resolves it.

**Sheets + columns (this is the field reference you asked for)**

| Sheet | Key | Columns | Notes |
|---|---|---|---|
| `ICD10_Findings` | `code` | code, name, specialty_group, description, active | `specialty_group` must be one of the 10 enum codes (listed in `_README`) |
| `CDT_Procedures` | `code` | code, name, specialty_group, description, **unit_price**, tax_rate, linked_code, active | `linked_code` = service code this procedure rolls up to (optional) |
| `Services_Fees` | `code` | code, name, category, unit, **unit_price**, tax_rate, linked_code, active | `linked_code` = procedure code this service prices |
| `Fees` | `code` | code, name, linked_code, **unit_price**, tax_rate, active | Standalone price-list overlays |
| `Inventory_Items` | `code` | code, name, category, unit, **unit_price**, active | |
| `Expense_Items` | `code` | code, name, category, active | |
| `Request_Types` | `code` | code, name, category, active | `category` = default assignee role |
| `Tags` | `code` (or `name`) | code, name, scope, active | `scope` must be `case`, `patient`, `job`, or `plan` |
| `Consent_Templates` | `name` | code, name, category, **body_html**, active | `body_html` is the full HTML template; placeholders like `{{patient_name}}`, `{{patient_age}}`, `{{clinic_name}}`, `{{doctor_name}}`, `{{procedure_list}}`, `{{tooth_numbers}}`, `{{print_date}}` are resolved at print time |
| `_README` | — | — | Lists valid specialty codes, tag scopes, boolean conventions, key columns |

**Conflict rules**
- Existing row with same `code` (or `name` for consent/tags): default action = **Replace**, flip to Keep/Skip per row.
- Duplicate rows inside the upload itself: last one wins, warning shown in preview.
- Bad `linked_code`, unknown `specialty_group`, bad tag `scope` → marked **Invalid**, listed but not applied.
- Empty/unchanged columns leave existing values untouched (only sheets you edited are touched).

**Bulk-edit discoverability**
Add a small `Bulk edit` button on each preset list page (Procedures, Services, Fees, Tags, Expense, Request types, Inventory, Consent Forms) that deep-links to `/admin/catalog?tab=<entity>`. No new sidebar items.

---

## 2. Wiring audit + production-readiness checks
- **Linked codes**: Validator already runs (procedure↔service↔fee). I'll extend it to also check that an inventory item referenced by an expense actually exists, and warn (not block) when toggling `active=false` on a code currently referenced by an open invoice/procedure_record.
- **Audit trail**: every row written via bulk import gets an `audit_logs` entry with `source: 'bulk_catalog_import'`, the actor's user id, and the before/after JSON.
- **RBAC**: `/admin/catalog` route + buttons gated on `isAdmin`. Bulk-edit deep-links inherit the same gate (no leakage to other roles).
- **No DB migration needed** — uses existing `presets`, `consent_templates`, `audit_logs`.
- **Atomicity**: writes happen row-by-row; errors collected and reported. (Full transactional batching would need an edge function — flagged as Phase B if you want it.)

---

## 3. Admin navigation cleanup

Current admin block has 18 entries with overlap. Proposed grouping (still one Admin section, just subtitled):

```text
Admin
├─ Workspace
│   ├─ Team
│   ├─ Roles & Permissions
│   ├─ Permissions Matrix (read-only)
│   └─ Settings
├─ Catalogs & Templates
│   ├─ Clinical Catalog (Bulk I/O)        ← was /admin/catalog
│   ├─ Presets                            ← deep-link target for bulk edit
│   ├─ Notification Templates
│   └─ Visual Guides
├─ Knowledge
│   ├─ Knowledge Base
│   └─ Knowledge Engine (Agent Ingest)
├─ Monitoring
│   ├─ System Health
│   ├─ Data Quality
│   ├─ Critical Transitions
│   └─ Activity Logs
└─ Data
    ├─ Export Data
    ├─ Archives
    ├─ Tools Library
    └─ Inbox — All Users
```

Removals/merges:
- `Presets` and `Clinical Catalog` stay as separate links but now sit in the same sub-group, with cross-links between them, so the relationship is obvious.
- `Knowledge Base` and `Knowledge Engine` collapse under "Knowledge" sub-label (both still exist, no functionality removed).

Implementation: a thin sub-label rendering inside the existing Admin block — no router changes, no new pages, no permission changes.

---

## 4. Procedures & Ledger: realtime + simpler UI

### Realtime gap (root cause of "doesn't update unless I refresh")
- `PatientNotesLedger` already subscribes to `patient_notes` realtime — but **adding a finding or plan does not write to `patient_notes`**, so the ledger has nothing to listen for.
- `ProcedureExecutionInline` has no realtime subscription at all — it reloads only after its own mutations.

**Fix**
- Add a lightweight realtime channel inside `ProceduresAndLedgerPanel` (one channel, both children invalidate) listening to: `procedure_records`, `clinical_findings`, `treatment_plan_options`, `treatment_plans`, `patient_notes`, all filtered on `patient_id`.
- On any event → debounced (500 ms) refresh of both the procedure list and the ledger.
- For the *ledger* to actually show findings/plans changes (not just procedures), emit a synthetic ledger row via `logStateChange` (already used for procedures) on:
  - `finding.created / updated / deleted`
  - `plan.created / status_changed / accepted`
  This way every clinical mutation produces a single timeline entry the ledger renders, and the realtime channel makes it appear instantly.

### Simpler "Procedures & Ledger" surface
Today the panel stacks: ad-hoc add → execution list (grouped by plan) → ledger. Three different add affordances are scattered.

Redesign — **one panel, one toolbar, three lists below**:

```text
┌─────────────────────────────────────────────────────────────┐
│  Procedures & Ledger                  [+ Add ▾]  [Invoice]  │
│                                       └─ Procedure          │
│                                       └─ Execute from plan  │
│                                       └─ Ledger note        │
├─────────────────────────────────────────────────────────────┤
│  ▸ From plans (3)                                           │
│      • #16 Composite — planned     [Start] [Complete]       │
│      • #28 Extraction — in_progress [Complete]              │
│  ▸ Standalone procedures (1)                                │
│      • Scaling — completed · $80 · unbilled                 │
│  ▸ Ledger (timeline)                                        │
│      • 10:42  Finding added · #36 caries                    │
│      • 10:40  Plan "Phase 1 Restorative" created            │
│      • 09:15  Procedure #16 composite — completed           │
└─────────────────────────────────────────────────────────────┘
```

Rules:
- One `+ Add` menu replaces the three separate entry points. Each option opens the same compact inline form already used today (no duplicate forms).
- "Execute from plan" lists planned procedures from this patient's open plans; selecting one pre-fills the form. This replaces the ad-hoc + plan-execution split.
- Ledger is now the bottom timeline and includes findings/plans/procedure events in chronological order. Manual note button stays.
- Counts on each collapsible group; everything collapses on mobile to save space; expanded by default on desktop.
- Existing functionality preserved: voice-to-clinical mic at top, Generate Invoice button, edit-history popovers, billing forward.

No file deletions. Only `ProceduresAndLedgerPanel`, `ProcedureExecutionInline`, and `PatientNotesLedger` change; new shared `useProceduresLedgerRealtime` hook hosts the channel.

---

## Files touched

- `src/pages/AdminCatalogIO.tsx` — add per-tab field hint text, add audit_logs write on apply.
- `src/lib/catalog-xlsx.ts` — extend validator (inventory/expense link warn-only); enrich `_README` with placeholder reference for consent body_html.
- `src/pages/PresetForms.tsx`, `src/pages/ConsentForms.tsx` — add `Bulk edit` deep-link button.
- `src/components/Sidebar.tsx` — sub-grouped Admin block (no routes change).
- `src/components/clinical/ProceduresAndLedgerPanel.tsx` — new layout + unified `+ Add` menu.
- `src/components/clinical/ProcedureExecutionInline.tsx` — expose internal "add" form via prop so the unified menu drives it; remove duplicate collapsible.
- `src/components/PatientNotesLedger.tsx` — include synthetic events from `domain_events` filtered to clinical types so the timeline is complete.
- New `src/hooks/useProceduresLedgerRealtime.ts` — single channel for all clinical tables, debounced invalidation.
- `src/lib/apply-clinical-proposal.ts` and finding/plan mutation sites — call `logStateChange` so events flow into the ledger.

No DB migration, no edge function changes, no RLS changes, no new routes, no new sidebar items.

---

## Out of scope (call out explicitly)
- Versioned/effective-dated price history (current plan overwrites with audit log only).
- A separate Pricing module (handled inside the unified workbench).
- Transactional all-or-nothing import (current plan is row-by-row with full error report).

Confirm and I'll implement.
