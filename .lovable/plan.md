
# Goal

Make the Clinical workspace read at-a-glance, simplify the legend wording, fix the "plan finalised → procedures don't refresh" gap, normalise popover/badge text so codes are replaced by short descriptions, pin the dental chart on desktop while the procedure/ledger column scrolls, and slim mobile toolbars to icon buttons with hover/long-press tooltips. All changes are presentation + a few small wiring fixes — no schema changes.

---

## 1 · Specialty-driven colours: verify & close the gaps

Today colours resolve via `preset.specialty_group → specialty colour → preset.mappings.color override → code/name inference → hash`. The pipeline is correct, but a few entry points still bypass it:

- `ClinicalWorkflowPanel.renderQuadrant` (the *old* in-panel mini chart at lines 180-217) uses ad-hoc green/red/amber classes instead of `useClinicalColorMap`. It's only referenced by an unused `DentalChart` component — delete the dead code so the real `ClinicalToothChart` is the only chart in the app.
- `ProcedurePickerCombobox`, `ProcedureExecutionInline`, plan-section chips in `PlanEditor`, and `JourneyView` already pass through `useClinicalColorMap`; add a quick audit pass and swap any remaining hard-coded chips for `<ClinicalSwatch />`.
- Verify `clinical-codes` (ICD-10 catalogue rows surfaced by `useClinicalCodes`) inherit colour via `colorMap.forCode(code)` everywhere. Add a small dev-only `console.assert` in `useClinicalColorMap` that warns once if `forCode` falls through to the hash bucket — this helps spot any future preset gaps in production without changing behaviour.

No data backfill needed; the runtime resolver covers missing `specialty_group`.

## 2 · Legend simplification

Rewrite the "Severity & state" row in `ClinicalToothChart` to drop the px values and any "+ glow" technical wording. Final copy:

```
Border        thickness = severity (Mild · Moderate · Severe)
Border colour = finding's specialty
Dotted ring   = planned / in-progress procedure colour
Solid fill    = completed procedure colour
Hatched       = conflict — finding / plan / execution disagree
```

The three severity swatches stay (1/2/3 px borders are still drawn) but are labelled simply "Mild / Moderate / Severe" with no parenthetical. The "Conflict" entry gets a one-line helper: *"Two records on the same tooth disagree — open the tooth to reconcile."* This finally tells the user what conflict means and when it appears.

## 3 · "What do findings on the chart even do?"

Findings already drive border colour + severity weight. Make their *purpose* obvious:

- In the chart action bar, when ≥1 tooth has a finding, show a contextual chip: *"3 findings on selection — Create plan"* that switches to the Plans tab and pre-fills the form (the existing `onCreatePlanFromFindings` wiring already supports this — wire the chart button to it).
- The legend's "Findings on this chart" group already exists; add a one-line caption above it: *"Findings here become candidates for new plans."*

## 4 · Plan → Procedures & Ledger refresh after finalise

Bug: `finalizePlan` in `TreatmentPlanOptionsPanel` calls `onPlanFinalized(opt)`. The parent (`ClinicalWorkflowPanel`) handler is `() => { ...; loadProcedures(); }`, but the *Procedures & Ledger* surface (`ProcedureExecutionInline` inside `ProceduresAndLedgerPanel`) maintains its own local query and does not re-fetch on parent state changes. Fix:

- Pass `reloadSignal` prop (incrementing number) from `ClinicalWorkflowPanel` → `ProceduresAndLedgerPanel` → `ProcedureExecutionInline`. Bump it inside `loadProcedures`.
- Bump the same signal after `add_procedure` quick-action so newly-planned procedures from the chart popover also appear immediately in the ledger.
- Also call `invalidateClinical(patientId)` (already imported) inside `onPlanFinalized` so any React-Query consumers (patient summary, kanban) refresh.

## 5 · Popover & badge wording — codes vs descriptions

Audit and standardise:

| Surface | Now shows | Change to |
|---|---|---|
| Tooth tooltip "Finding:" row | description OR comma-joined codes | description (fallback: first code only) — *never* the code list |
| Plan editor "Linked findings" badge | `12 · K08.530` | `12 · Embedded teeth` (short description from preset / `clinical_codes.description`) — code stays as `title` on hover |
| Procedure rows in tooltip / ledger | `Accession of tissue specimen – biopsy` (already description) | unchanged |
| Findings ICD-10 picker rows | code + description (correct) | unchanged |
| Chart status counters (Findings · Planned · In Progress · Completed · …) | already short | unchanged |
| Filter chip toolbar (`All (10) · Procedure (6) · Finding (7) …`) | mix of count + icon | normalise to `Icon + Label (n)` with consistent spacing |

Add a tiny helper `shortDescribe(code, fallback)` in `src/lib/clinical-color-map.ts` (or new `clinical-labels.ts`) that returns description from preset/code maps with code as `title`. Use it in `ClinicalToothChart` tooltip, `TreatmentPlanOptionsPanel` linked-findings badges, and `PlanEditor` finding chips.

## 6 · Desktop layout — pin the chart, scroll the rest

In `ClinicalWorkflowPanel` (xl+ grid):

- Wrap the **left column's chart card** in a sticky positioner: `xl:sticky xl:top-16 xl:self-start xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto`.
- Move the `Procedures & Ledger` card into a separate scrollable sibling beneath. Because the left column is already a flex stack, change to a nested 12-col inside `xl:col-span-8`:
  - chart sticky on the left (col-span-5 at xl, full-width below)
  - procedures + ledger scroll on the right (col-span-7 at xl)
- Move the **Clinical Summary** strip (8 Findings · 0 Planned · 4 Completed …) out of the top full-width row and into the right-aside header above the `Findings · Plans` tabs (free space at xl+). On mobile/tablet it stays at top.

This gives the user a fixed chart while the procedure list, ledger, and notes scroll freely.

## 7 · Mobile toolbar — sleek icon buttons

Replace text-heavy buttons with icon-only `Button size="icon"` variants in:
- Chart action bar (Quadrant chips UR/UL/LR/LL stay as text, but `Upper / Lower / Full mouth / Deciduous` become icons with `Tooltip` + `aria-label` containing the long label).
- `ClinicalSummary` strip on mobile collapses to a horizontally-scrollable single row of icon+count pills (`Stethoscope 8`, `ClipboardList 0`, `Activity 4` …).
- Filter chip toolbar (`Today / 7d / All / Procedure / Finding / Note / Invoice`) becomes icon chips with text only for the active one; tap-and-hold (mobile) or hover (desktop) opens a tooltip showing the label.

Use the existing `Tooltip` provider so the same chip works for both pointer + touch (touch-long-press opens the tooltip; we add `onTouchStart` to surface it).

## 8 · Plan editor "cells don't show full value"

The 12-col procedure row in `TreatmentPlanOptionsPanel` line 338-347 squeezes `Procedure name (col-4) · Code (col-2) · Fee (col-2) · Units (col-2) · Total (col-1) · Trash (col-1)`. On the embedded right-rail (xl col-4) this clips. Restructure to a stacked layout at narrow widths:

- xl+ inline grid stays as-is but with `Procedure col-5 · Code col-2 · Fee col-2 · Units col-1 · Total col-1 · Trash col-1`.
- below xl, stack to two rows: row 1 = `Procedure name (full-width)`; row 2 = `Code · Fee · Units · Total · Trash` in flex with `tabular-nums` and `text-right` on Fee/Units/Total.
- Numeric inputs get `inputMode="decimal"` and a min-width so values aren't truncated.

## 9 · Cross-module consistency sweep

- `PlanEditor`, `JourneyView`, `case-pdf.ts`, share-link plan view: confirm they call `useClinicalColorMap`/`<ClinicalSwatch>`; replace any remaining ad-hoc colour with the shared resolver.
- Admin → Catalog & Presets (`AdminCatalogIO`, `PresetForms`): ensure `specialty_group` is editable and shown as a swatch chip in the list (the column already exists). Add a read-only "Inferred specialty" hint next to code-based presets when `specialty_group` is null, sourced from `clinical-code-specialty.ts`.
- `docs/wiring-report.md`: append a Pass-7 section documenting the legend rewording, sticky layout, plan-finalise refresh fix, label normalisation helper, and mobile icon-toolbar pattern.

---

# Technical summary

```
src/components/clinical/ClinicalToothChart.tsx
  ├─ legend copy: drop "3px + glow", parenthetical px values
  ├─ add Conflict helper line + Findings caption
  └─ contextual "Create plan from findings" chip in action bar

src/components/clinical/ClinicalWorkflowPanel.tsx
  ├─ delete dead in-panel DentalChart + getToothColor + toothInfoMap
  ├─ sticky chart card on xl+ ; nested 12-col inside left column
  ├─ move ClinicalSummary into right-aside header at xl+
  ├─ bump reloadSignal after add_procedure / plan-finalise
  └─ pass reloadSignal → ProceduresAndLedgerPanel → ProcedureExecutionInline

src/components/clinical/ProceduresAndLedgerPanel.tsx
  └─ accept + forward reloadSignal prop

src/components/clinical/ProcedureExecutionInline.tsx
  └─ refetch when reloadSignal changes

src/components/clinical/TreatmentPlanOptionsPanel.tsx
  ├─ procedure row: 2-row stacked layout < xl ; tabular-nums on numbers
  ├─ Linked-findings badge: short description, code as title only
  └─ call invalidateClinical(patientId) after finalize / unfinalize

src/lib/clinical-labels.ts (NEW)
  └─ shortDescribe(code, fallback) using preset + clinical_codes cache

src/lib/clinical-color-map.ts
  └─ dev-only console.warn once when forCode falls to hash bucket

src/pages/PlanEditor.tsx, src/pages/JourneyView.tsx, src/lib/case-pdf.ts
  └─ audit pass: ensure ClinicalSwatch / colorMap used for every chip

src/pages/AdminCatalogIO.tsx, src/pages/PresetForms.tsx
  ├─ show specialty swatch + label in preset list
  └─ "Inferred:" hint when specialty_group is null and code maps via clinical-code-specialty.ts

src/components/ui/* (no new components — reuse Button size="icon" + Tooltip)
docs/wiring-report.md  — append Pass-7 notes
```

# Out of scope

- No DB migrations; no edits to `presets`, `clinical_findings`, `procedure_records` shape.
- No billing / RLS / auth changes.
- No new clinical-catalog rows (the existing JSON already carries `specialty_group`).
- No redesign of the case-submission tooth picker.

# Risk & rollback

All changes are presentation + a derived-data refresh signal + one helper. Each file can be reverted independently. The dead `DentalChart` removal is safe because no `<DentalChart />` JSX call sites exist in the panel after the workflow refactor.
