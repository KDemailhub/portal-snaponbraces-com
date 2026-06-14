
# Goal

At a glance, the chart should tell the clinical story for every tooth:

```
Tooth border        = latest active FINDING   colour = finding's specialty/code colour
                                              weight = severity (mild/moderate/severe)
Inner dotted ring   = latest PLANNED or IN-PROGRESS procedure
                                              colour = procedure's specialty/code colour
                                              (planned only when plan is approved, OR
                                               procedure already created on that tooth)
Solid fill          = latest COMPLETED procedure
                                              colour = procedure's specialty/code colour
                                              (~55% alpha so the tooth number stays readable)
Hatch overlay       = reconciliation conflict (unchanged)
Selection halo      = current working set (unchanged)
Extras dot row      = up to 3 additional entries + "+N" overflow (unchanged)
```

"Latest" = max `created_at`, computed once in the aggregator.

# 1 · Make severity visually appreciable

Today the severe/moderate/mild border weights are 2.5 / 2 / 1.75 px — visually indistinguishable on small tooth tiles. Replace with a clearly stepped scale plus a secondary cue so the difference reads at a glance and remains accessible:

| Severity | Border width | Border style | Outer halo |
|----------|--------------|--------------|------------|
| Severe   | 3 px         | solid        | 1 px soft glow in finding colour at 35% alpha |
| Moderate | 2 px         | solid        | none |
| Mild     | 1 px         | solid        | none |
| None     | 1 px         | solid neutral `hsl(var(--border))` | none |

The halo is rendered as an absolutely-positioned span (so it doesn't interfere with the CSS `border` width), only when a severe finding exists. Selection ring still wins visually because it uses `ring-2` on top.

The legend swatches are updated to render the same three weights so the user can map the chart to the legend without guessing.

# 2 · Guarantee a colour for every finding & procedure

Colour today resolves in this order: `preset.specialty_group` → `preset.mappings.color` → hashed fallback. That's fine for items linked to a preset, but two gaps remain:

1. **Findings entered as free-text** (no ICD-10 code, no matching preset by name) currently fall back to a deterministic hash — visually inconsistent.
2. **ICD-10 codes from `clinical_codes`** (used in the Findings popover and saved on `clinical_findings.icd10_codes`) have no specialty mapping today, so the same code can render in different colours depending on whether a matching preset exists.

Fix in two parts, all read-side only — no schema change:

**2a. Code → specialty inference (client side).** Add `src/lib/clinical-code-specialty.ts` that maps an ICD-10 chapter / CDT range to a `SpecialtyGroup`. Examples: `K02*` (caries) → `restorative`, `K04*` (pulp/periapical) → `endodontics`, `K05*` (periodontal) → `periodontics`, `K07*` (orthodontic anomalies) → `orthodontics`, `K08*` (loss of teeth, edentulism) → `prosthodontics`, `S02.5*` (tooth fracture) → `restorative`, `Z01.20` (dental exam) → `diagnostic_preventive`, CDT `D7xxx` → `oral_surgery`, `D6xxx` → `implantology` / `prosthodontics`, `D8xxx` → `orthodontics`, `D4xxx` → `periodontics`, `D3xxx` → `endodontics`, `D2xxx` → `restorative`, `D1xxx` → `diagnostic_preventive`, `D9xxx` → `paed_tmd_sleep_adjunctive`. Anything unmatched returns `undefined`.

**2b. Extend `makeColorMap` resolution.** Update `forCode` / `forName` in `src/lib/clinical-color-map.ts`:

```
forCode(code):
  1. preset map hit by code → that colour (already specialty-aware)
  2. clinical-code-specialty.ts → specialtyColor()
  3. hashed fallback

forName(name):
  1. preset map hit by name → that colour
  2. token match in clinical-code-specialty keywords ("caries", "RCT", "extraction"…)
  3. hashed fallback
```

This guarantees every finding/procedure renders in a colour that reflects its specialty, even without a preset row.

**2c. Backfill specialty on existing presets.** Add a one-shot util (`scripts/backfill-preset-specialty.ts`, run-once manual) that walks `presets` with `specialty_group IS NULL` and infers from `code` / `name` using the same map. Optional — not required for the visual fix because the runtime resolver already handles missing data; included so AdminCatalogIO exports stay accurate.

# 3 · Tighten the "planned dotted ring" rule

Today the ring shows for any procedure with status `planned` or `in_progress`, regardless of plan approval state. Refine in `stateByTooth`:

- A procedure goes into `planned` bucket if **either**:
  - the `procedure_records` row exists with status `planned` / `in_progress` (already created → user committed), **or**
  - its parent plan section belongs to a `treatment_plans` row whose `status` is `approved`.

To keep the chart presentation-only, the parent panel (`ClinicalWorkflowPanel`) is responsible for filtering procedures it passes down — it already loads `procedure_records`; we extend the parent to also pull the plan status for any procedure linked back to a `plan_section_id` (column already exists on `procedure_records`) and drop "draft plan" procedures from the array. No new query if we piggy-back on the existing plans query.

# 4 · Propagate the same colour pipeline across connected modules

The colour resolver is already shared via `useClinicalColorMap`, but several surfaces still use ad-hoc colouring. Wire them through the same hook so a finding/procedure looks identical everywhere:

| File | Current state | Change |
|------|---------------|--------|
| `src/components/clinical/ProcedurePickerCombobox.tsx` | already uses colorMap | verify only |
| `src/components/clinical/ProcedureExecutionInline.tsx` | already uses colorMap | verify only |
| `src/components/clinical/ClinicalWorkflowPanel.tsx` | passes findings/procedures with `created_at` | add plan-status filter from §3 |
| `src/pages/PlanEditor.tsx` | uses default chip colours | swatch each plan-section row using `colorMap.forCode(code)` / `forName(name)` |
| `src/pages/JourneyView.tsx` | renders tooth chips in plan/share view | use the same swatch component |
| `src/components/case-submission/SubmittedItemsCard.tsx` and `CaseItemEditor.tsx` | already render tooth chart; no colours today | optional: add specialty swatch when item is mapped to a preset |
| `src/components/clinical/PalmerToothGrid.tsx` (read-only summary) | accepts a `statusMap`; today only neutral | accept an optional `colorMap` so PDFs / share views render the same colours as the live chart |
| `src/lib/case-pdf.ts` and share-link renderers | n/a | reuse the same swatches when emitting PDFs/share HTML (no schema change, presentation only) |

A single helper `src/lib/clinical-swatch.tsx` exports a `<ClinicalSwatch code? name?>` component so every surface is one line: `<ClinicalSwatch code={f.code} />`.

# 5 · Legend & tooltip alignment

- Legend severity row renders the actual three border-weight swatches (1/2/3 px) + soft glow for severe so users can map chart to legend.
- Each in-use finding/procedure pill in the legend gets the **same colour** as the tooth border/fill, taken from the updated `colorMap` — so the legend stays a faithful index.
- Tooltip header for each entry shows a colour swatch beside the label (currently text-only) so a hover instantly explains what the colour means.

# 6 · Out of scope

- No DB migrations. (`specialty_group` already exists on `presets`; ICD-10 mapping is computed client-side.)
- No billing / RLS / auth changes.
- No new presets seeded by this pass — backfill script is opt-in.
- No redesign of the case-submission tooth picker beyond the optional swatch.

# Technical summary

```
src/lib/clinical-code-specialty.ts        (NEW) ICD-10 / CDT → SpecialtyGroup
src/lib/clinical-color-map.ts             extend forCode/forName fallback
src/lib/clinical-swatch.tsx               (NEW) shared <ClinicalSwatch>
src/components/clinical/ClinicalToothChart.tsx
  ├─ severity → 1/2/3 px + severe soft glow
  ├─ legend swatches mirror new weights
  └─ tooltip rows get colour swatch
src/components/clinical/ClinicalWorkflowPanel.tsx
  └─ filter draft-plan procedures out of "planned" bucket
src/pages/PlanEditor.tsx                  use ClinicalSwatch per row
src/pages/JourneyView.tsx                 use ClinicalSwatch per row
src/components/clinical/PalmerToothGrid.tsx
  └─ accept optional colour resolver for share/PDF surfaces
scripts/backfill-preset-specialty.ts      (NEW, opt-in)
```

# Risk & rollback

All changes are presentation + a single derived-data filter. Reverting any one file restores prior behaviour. No data is rewritten unless the optional backfill script is run.
