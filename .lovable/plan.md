Large multi-part upgrade. Will ship in 5 phases, each independently testable.

## Phase 1 — Catalog hard-replace + new specialty colour system

**New 10 specialty groups** (exact palette, replacing the old hashed palette in `src/lib/clinical-color-map.ts`):

| Code | Name | HSL |
|---|---|---|
| diagnostic_preventive | Blue | hsl(210, 80%, 55%) |
| restorative | Green | hsl(150, 55%, 45%) |
| endodontics | Amber | hsl(45, 95%, 50%) |
| periodontics | Purple | hsl(280, 60%, 60%) |
| oral_surgery | Red | hsl(0, 75%, 55%) |
| orthodontics | Orange | hsl(25, 90%, 55%) |
| prosthodontics | Plum | hsl(320, 50%, 55%) |
| implantology | Teal | hsl(180, 60%, 45%) |
| oral_medicine_oncology | Rose | hsl(345, 75%, 60%) |
| paed_tmd_sleep_adjunctive | Slate | hsl(215, 15%, 50%) |

Steps:
1. Migration: add `specialty_group` enum column on `presets` (nullable text — use string codes above).
2. Edge function `seed-clinical-catalog` (or admin-only SQL) that **hard-replaces** every preset with type in (`icd10`, `procedure`, `service`, `fee`): permanently delete and reseed from the uploaded XLSX (281 ICD-10 + 339 CDT rows), each tagged with `specialty_group` and `mappings.color` from the table above.
3. Rewrite `clinical-color-map.ts` so colour resolves from `specialty_group` first, then preset id (hash fallback). Update legend (`PalmerToothPicker`) to render the 10-group legend instead of severity colours.
4. All clinical chart, finding badges, procedure pills, plan section chips read from the new map automatically.

## Phase 2 — Bulk Import / Export (Admin → Settings → Catalog)

Industry-standard: **single XLSX workbook**, one sheet per preset type, downloadable as the live template (always reflects current schema).

Sheets:
- `ICD10_Findings` — code, short_name, specialty_group, clinical_notes, color_override, active
- `CDT_Procedures` — code, name, specialty_group, description, linked_icd10, fee_default, color_override, active
- `Services_Fees` — code, name, category, unit, unit_price, tax_pct, active
- `Consent_Templates` — code, title, body_md, placeholders_csv, active
- `_README` — column docs + valid specialty_group codes

Flow (new page `/admin/catalog-io`):
1. **Download Current** → exports live data as the template (admin always has a working baseline).
2. **Download Blank Template** → headers + example row.
3. **Upload** → edge function `catalog-import` parses XLSX → dry-run preview table: `New / Update / Unchanged / Conflict` per row.
4. **Conflict resolution** — for each duplicate code, admin picks `Keep existing`, `Replace with imported`, or `Skip`. Bulk actions: "Replace all conflicts", "Keep all existing".
5. **Commit** → applies in a single transaction; emits `catalog.imported` event; writes audit log.

RBAC: admin only.

## Phase 3 — Consent presets + placeholder engine

1. New preset type `consent_template` (already exists as `consent_templates` table — extend it). Managed at **Settings → Presets → Consent Forms** with a rich-text editor (existing `ConsentFormEditor`).
2. Placeholder picker side-panel in editor: insert chips like `{{patient_name}}`, `{{patient_age}}`, `{{patient_sex}}`, `{{doctor_name}}`, `{{clinic_name}}`, `{{lab_name}}`, `{{procedure_name}}`, `{{tooth_numbers}}`, `{{plan_name}}`, `{{invoice_number}}`, `{{today_date}}`, `{{today_time}}`, `{{printed_by}}`, `{{printed_at}}`, `{{patient_id}}`, `{{phone}}`, `{{email}}`.
3. **Generate flow** on patient: button opens fullscreen dialog (90vw desktop, 100vw mobile) with resolved placeholders, editable, A4 preview.
4. **Print** → opens print dialog, simultaneously: insert `signed_consents` (or new `consent_drafts`) row with final HTML, timestamp, `printed_by`, then write a `patient_notes` entry with kind=`consent_printed` so it surfaces in the Reconciliation Ledger.

## Phase 4 — Clinical layout redesign

`ClinicalWorkflowPanel`:
```text
┌────────────────────────────────────────────────────────────┐
│ Toolbar: tooth selector pill • Add Finding • Add Plan • …  │
├──────────────────────────────────────┬─────────────────────┤
│ LEFT (8/12 desktop, full on mobile)  │ RIGHT (4/12)        │
│                                      │                     │
│  Dental Chart (Palmer picker)        │ Tabs: Findings|Plans│
│  Legend (10 specialty groups)        │ (READ-ONLY summary, │
│                                      │  larger font, no    │
│  Procedures & Ledger panel           │  add forms, no      │
│   • Live-search procedure combobox   │  duplicate inputs)  │
│     (Command + cmdk filter on name & │                     │
│     CDT code, grouped by specialty   │ Findings list shows │
│     with colour dot)                 │ tooth, ICD-10, note │
│   • Inline add row → "Add & mark     │                     │
│     done" → emits to billing         │ Plans list shows    │
│   • Reconciliation ledger below      │ phase, sections     │
└──────────────────────────────────────┴─────────────────────┘
```

Changes:
- Remove "Add Finding" form on right column — only display.
- Procedure combobox uses `cmdk` with fuzzy search across name + CDT code + specialty.
- Larger font for right column lists (text-sm → base, looser line-height).
- Mobile: right column moves below LEFT, becomes collapsible accordions.

## Phase 5 — Save-and-exit + sidebar bug

1. **Invoice editor**: change `Save` handler to `await save(); navigate(-1)` (or to `/billing`). Same for: Patient editor, Plan editor, Procedure execution dialog, Consent editor — anywhere there's a redundant "stay on page after save". Add explicit `Save & Continue` secondary button where users do need to stay (plan editor while editing many sections).
2. **Sidebar missing modules on super-admin first load** — investigation: `useRole` likely returns null before `user_roles` resolves; sidebar memo doesn't re-render when role hydrates. Fix in `Sidebar.tsx` / `useRole.tsx`: subscribe to role changes via React Query and gate render on `isLoading`. Add a skeleton instead of empty nav.

## Technical details

- Migrations: add `specialty_group text` to `presets`; add `consent_drafts` table (id, patient_id, template_id, html, printed_by, printed_at, ledger_note_id) with proper RLS + GRANTs.
- New files: `src/lib/specialty-colors.ts` (single source of truth, both Tailwind & inline use); `src/pages/AdminCatalogIO.tsx`; `supabase/functions/catalog-import/index.ts`; `src/components/consent/PlaceholderPicker.tsx`; `src/components/consent/ConsentPrintDialog.tsx`.
- Edited: `src/lib/clinical-color-map.ts`, `src/components/clinical/ProceduresAndLedgerPanel.tsx`, `src/components/clinical/ProcedureExecutionInline.tsx`, `src/components/clinical/ClinicalWorkflowPanel.tsx`, `src/components/clinical/PalmerToothPicker.tsx`, `src/components/Sidebar.tsx`, `src/pages/Billing.tsx` (invoice save), `src/pages/ConsentForms.tsx`, `src/hooks/useRole.tsx`.
- One-time data migration drops every preset where `type in ('icd10','procedure','service','fee')` then reseeds from the uploaded XLSX values (281 + 339 rows, parsed into a SQL `insert ... values` block).
- All new tables follow the public-schema GRANT + RLS pattern.

## Out of scope (will note for follow-up)
- Per-clinic price overrides (Phase 2 ships global pricing only).
- AI-assisted catalog mapping for non-CDT codes.
