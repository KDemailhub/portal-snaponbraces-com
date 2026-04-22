

## Rules-driven Case Request items — one engine for every dental & ortho service

Replace the current "one-form-per-request-type" model with a single **Item Spec registry** stored in `presets`. The form renders dynamically from each spec; case requests store one structured row per item; on acceptance each item becomes one phase + one invoice line.

---

### 1. The Item Spec — single source of truth

Each `presets` row of `category='request_type'` carries an **Item Spec** in `applies_to` (jsonb) plus its existing `fields` (jsonb). One row defines everything the UI and backend need:

```jsonc
{
  // applies_to (rules)
  "code": "ALIGNERS_FULL",                  // stable item code
  "group": "orthodontic",                   // grouping for picker
  "subcategory": "Orthodontic services",
  "requires_chart": true,                   // shows tooth chart?
  "requires_arch": true,                    // shows Upper/Lower/Both?
  "param_tabs": ["clinical","technical","attachments"],
  "qty_rule": { "kind": "arch_count" },     // auto-derive qty
  // alternatives: { "kind":"tooth_count" } | { "kind":"manual" } | { "kind":"fixed", "value":1 }
  "phase_template": "Aligner Therapy",      // workbench phase name
  "plan_preset_id": "<uuid>",               // hydrates plan sections
  "billing": { "unit":"set", "tax_pct":18 },
  "is_template": false
}
```

`fields` continues to hold the per-tab field list (label, type, options, required, default, tab). The picker, chart, qty, phase, billing all read from one place — no hardcoded branches.

**Bundled defaults** (idempotent reseed): 30 canonical specs covering Orthodontic (aligners, refinement, retainers, IPR planning, fixed appliances, removable appliances, indirect bonding, bite plates, expanders, space maintainers), Dental Lab (crowns & bridges, implant prosthesis, veneers, inlay/onlay, dentures full/partial, frameworks, wax-ups, surgical guides, splints, night guards), Diagnostic & Misc (models & prints, study models, mock-ups, trays/jigs, photography review, scan review, custom abutment, occlusal splint).

Admins add/edit any spec (including chart requirement, qty rule, fields, fees, tax, phase mapping) in the existing **Settings → Presets → Request Types** screen, augmented with the new rule fields.

---

### 2. Schema (one migration, additive)

```sql
-- Structured per-item rows (replaces the flat request_items jsonb)
CREATE TABLE public.case_request_items (
  id uuid primary key default gen_random_uuid(),
  case_request_id uuid not null references public.case_requests(id) on delete cascade,
  preset_id uuid references public.presets(id),
  item_code text,                    -- snapshot of preset.applies_to.code
  item_name text not null,           -- snapshot
  qty numeric not null default 1,
  unit text,                         -- snapshot
  rate numeric not null default 0,
  arch_scope text,                   -- 'upper' | 'lower' | 'both' | null
  tooth_selection jsonb default '[]'::jsonb,   -- per-item teeth (FDI codes)
  parameters jsonb default '{}'::jsonb,        -- per-tab field values
  attachments jsonb default '[]'::jsonb,
  notes text,
  sort_order int default 0,
  -- linkage produced after acceptance
  linked_phase_id uuid references public.phases(id),
  linked_invoice_id uuid references public.invoices(id),
  linked_invoice_line_idx int,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

RLS: same model as `case_requests` (admin all; owner via `can_access_patient`). Realtime: enabled.

`case_requests.request_items` (legacy jsonb) stays for backward read; new code writes only to `case_request_items` and a one-time backfill migrates existing draft rows.

---

### 3. CaseSubmission UX (rules-driven render)

```text
┌──────────────────────────────── Case Request ────────────────────────────────┐
│  Patient · Provider · Tags                                                    │
├───────────────────────────────────────────────────────────────────────────────┤
│  ➕ Add item   [ServicePicker grouped by subcategory]   [Templates ▾]         │
│                                                                               │
│  ┌── Item 1: Aligners (full)                                       qty 2  ▾ ─┤
│  │   ╔═══ tabs: Clinical | Technical | Chart | Attachments ════════╗       │
│  │   ║  (fields rendered from preset.fields filtered by tab)        ║       │
│  │   ║  Arch ◉ Upper ◯ Lower ◉ Both     ← shown only if requires_arch║      │
│  │   ║  [Palmer Tooth Chart — same component used in clinical]      ║       │
│  │   ║  ← shown only if requires_chart; qty auto-updates from rule  ║       │
│  │   ╚═══════════════════════════════════════════════════════════════╝       │
│  │   ✏ edit   ⎘ duplicate   🗑 remove        Line total: $120                 │
│  ├──────────────────────────────────────────────────────────────────────────┤
│  │   Item 2: Crown & Bridge   qty 3   ...                                    │
│  └──────────────────────────────────────────────────────────────────────────┘│
│                                                                               │
│  Order Summary (sticky right rail)  ·  Discount %  Tax %  Submit               │
└───────────────────────────────────────────────────────────────────────────────┘
```

Behaviour rules (all derived from the spec, no hardcoding):
- **Service picker** is the only entry point. Selecting a service appends a new `case_request_items` row pre-filled with default qty/unit/rate.
- **Per-item tabs** are computed from `preset.applies_to.param_tabs`. If a tab has no fields it's hidden.
- **Chart** renders inside the *Chart* tab using the existing `<PalmerToothPicker>` (same component, same FDI numbering as Clinical Workflow). Selection is per item, persisted in `tooth_selection`.
- **Arch selector** appears only when `requires_arch=true`.
- **Qty derivation**:
  - `arch_count` → 1 if Upper or Lower, 2 if Both
  - `tooth_count` → length of `tooth_selection`
  - `fixed` → constant
  - `manual` → user-edited stepper
- **Each item is independently reviewable**: collapsible card with edit/duplicate/remove and a per-item validation badge.
- The previous "main" tooth chart and the multi-WO `Tabs` are removed; the unified chart still exists but only as the per-item Chart tab to keep clinical findings sync intact.

Mobile (≤640px): items stack as accordions; chart switches to bottom-sheet; Order Summary collapses to a CTA pill.

---

### 4. Acceptance → workbench mapping

`convertCaseToProject` rewritten to iterate `case_request_items`:

For each item (in `sort_order`):
1. Insert one **Phase** named `preset.applies_to.phase_template` (fallback: item_name). Set `phase.case_request_item_id = item.id` (new fk).
2. Hydrate **Treatment Plan** from `plan_preset_id` if set, copying tooth_selection into the appropriate plan section (IPR, attachments, restorative).
3. Materialise **clinical_findings** from tooth flags (already wired in current code).
4. Append one **invoice line** to the auto-draft invoice with `description = item_name`, `qty`, `rate`, `tax_pct`. Write back `linked_invoice_id` + `linked_invoice_line_idx` to the item row so each billed phase resolves back to its invoice line.

Result: 1 case request item ⇄ 1 phase ⇄ 1 plan ⇄ 1 invoice line, queryable both directions.

---

### 5. Settings / Presets screen updates

`PresetForms` → Request Types tab gains:
- **Rules** card per preset: chart-required, arch-required, qty rule, phase template, tax %, plan-preset link.
- **Field builder** already exists; add a per-field `tab` dropdown so admins assign each field to one of the spec's `param_tabs` (Clinical, Technical, Chart, Attachments, or any custom tab name).
- **Reseed defaults** button refreshes the 30-item canonical catalogue without overwriting admin edits (matches by `applies_to.code`).
- **Fee linkage**: each spec's `unit_price`/`fee_usd` flows to invoice line rate; tax % flows to invoice tax_data.

Identical edits propagate everywhere (case submission picker, billing, plan-preset hydration, kanban filters, command-centre intent chips).

---

### 6. Cross-module consistency

| Module | What changes |
|---|---|
| **Case submission** | Rules-driven items, single chart language, auto qty |
| **Workbench (PatientDetail)** | Each phase tile shows linked case_request_item_id badge; deep link back |
| **Plans / Plan Editor** | Hydrated from `plan_preset_id` carried by the item |
| **Clinical workflow** | Same `<PalmerToothPicker>` + flag taxonomy; findings already auto-created from chart flags |
| **Production** | `production_jobs` already created on conversion; now also linked to `case_request_item_id` for per-item job tracking |
| **Billing** | One invoice line per item with snapshot rate/qty/tax; line ↔ item ↔ phase navigable |
| **Inventory / Expenses / Assets / CRM / Communications / Notifications / Quick Capture / Kanban / Command Centre / Activity** | Read item_code from the item row to drive intent chips, badges, kanban grouping, notification templates, and quick-capture "attach to" targets |

Redundancy removed:
- Drop the `formData.request_type` single-select scalar (kept only for back-compat read).
- Drop `dynamic_data.work_order_forms` (parameters now live on each item).
- Drop the per-WO tooth chart; only per-item chart remains.
- Legacy 13 duplicate "Crown & Bridge"/"Implant" preset rows (with null subcategory) are archived in the migration.

---

### 7. Implementation batches

**Batch A — Schema + spec registry**
- Migration: `case_request_items` table + `phases.case_request_item_id` fk + reseed of 30 canonical specs with `applies_to` rules.
- `PresetForms` Rules card UI; per-field tab assignment.

**Batch B — CaseSubmission rewrite**
- New `<CaseItemEditor>` per-item card driven by spec; remove WO-form Tabs and the "main" chart.
- Save flow writes `case_request_items` rows.

**Batch C — Acceptance + linkage**
- `convertCaseToProject` iterates items → phase + plan + invoice line + write-back ids.
- Workbench phase tiles + billing list show linkage badges.

**Batch D — Cleanup + docs**
- Backfill legacy draft `request_items` jsonb → new table.
- Drop dead helpers; smoke test; update `audit-report.md`.

---

### Anticipated risks

| Risk | Mitigation |
|---|---|
| Existing drafts using `dynamic_data.work_order_forms` | One-time backfill on first open: synthesize one item per legacy row |
| Admins relying on existing fee presets | Rules card layered on top; existing prices preserved |
| Chart consistency with clinical | Single component `<PalmerToothPicker>`; flag taxonomy already unified in Batch 3 |
| Spec drift across env | "Reseed defaults" idempotent by `applies_to.code`; never overwrites custom rules |

### Verification

- Add 3 items (Aligners, Crown, Surgical Guide) in one request → chart appears only on the first; qty auto-sets to 2 when both arches selected.
- Edit each item independently; remove middle item; re-order persists.
- On acceptance: 3 phases created, 3 plans hydrated, 1 invoice with 3 lines, each phase tile links back to its case_request_item.
- Edit a spec in Settings → new rule reflected on next case submission without code change.

Out of scope: AI re-extraction (existing `extract-case-from-voice` keeps working since it already produces `request_items[]` — adapter maps to new rows), notification template overhaul, RLS rewrites.

