## Goal

On the IPR diagram, let the user click tooth numbers (single or bulk) and assign a marker from a legend palette. Markers persist with the plan section and render in every place the diagram is shown (PlanEditor, ReportView, JourneyView, PatientDetail). The CSV-derived missing/extracted detection still seeds the default state, but the user can override and add new marker types.

## Marker model

```ts
type ToothMarker = 'missing' | 'attachment' | 'button' | 'complex';

interface ToothMarkers {
  maxilla: Record<string, ToothMarker>;   // "14" -> "missing"
  mandible: Record<string, ToothMarker>;
}
```

Legend palette (semantic tokens added to `index.css` / `tailwind.config.ts`):

- `missing`     — black (`--tooth-missing`)   shown as filled black box with white ✕
- `attachment`  — grey  (`--tooth-attachment`)
- `button`      — blue  (`--tooth-button`)    (matches user's reference screenshot)
- `complex`     — magenta (`--tooth-complex`)

All chips/cells use 70% opacity on the tooth-number background so the look stays light, with full-opacity text and a thin ring on hover/selected.

## UX flow on the IPR diagram

1. `IPRQuadrantDiagram` gains a new `editable` sub-mode "tooth select" alongside the existing "contact select". The existing `Select & Assign Stages` button stays; a new sibling button `Mark Teeth` toggles tooth-select mode.
2. In tooth-select mode:
   - Tooth-number cells become clickable. Click toggles selection (Ctrl = multi, Shift = range within the arch row).
   - A floating toolbar appears below the diagram with 4 legend swatches (`Missing`, `Attachment`, `Button`, `Complex`) and a `Clear` swatch. Clicking a swatch assigns that marker to all selected teeth, then clears the selection.
   - Each tooth cell renders its current marker as a 70%-opacity rounded square behind the number (black ✕ for missing, coloured fill otherwise).
3. Read-only mode (ReportView / JourneyView / PatientDetail / share view) just renders the markers — no toolbar, no click.
4. CSV-derived extractions (`detectExtractions`) are merged in as defaults only when `toothMarkers` for that tooth is unset, so existing plans keep working and the 14/24/34/44 case in the reference screenshot still shows as black.

## Contact rendering rules

- Any contact cell adjacent to a tooth marked `missing` continues to render the black ✕ gap (existing behaviour).
- `attachment` / `button` / `complex` markers do NOT remove IPR contacts — they are tooth-level annotations only.

## Persistence

`plan_sections.data_json` for IPR sections is extended with an optional `toothMarkers` field. PlanEditor:

- Loads `toothMarkers` from `data_json` into local state when switching IPR tabs.
- Writes `{ ...iprData, toothMarkers }` back on save (existing `deletePlanSections` + `insertPlanSections` flow in `src/services/treatment-plans.ts` — no schema migration needed because `data_json` is `jsonb`).

Auto-detected extractions are still computed at upload time and saved as initial `toothMarkers` (`missing`) so the diagram works without manual setup for OnyxCeph CSVs.

## Files to change

1. `src/components/clinical/IPRQuadrantDiagram.tsx`
   - Accept new props: `toothMarkers`, `onToothMarkersChange`, internal `mode: 'contact' | 'tooth'`.
   - Refactor tooth-header rendering into a `ToothCell` that handles marker colour, 70% opacity, click + selection.
   - Add bottom legend palette (read in editable mode only) with 4 swatches + `Clear`.
   - Update both desktop `ArchTable` and mobile `ArchMobile` paths.
   - Keep existing `getAllContactKeys` export and contact-selection API untouched.

2. `src/pages/PlanEditor.tsx`
   - New state: `toothMarkers` per IPR section, `toothSelectMode`, `selectedTeeth`.
   - Pass `toothMarkers`, `onToothMarkersChange`, `extractions` (auto-detected from paired movement section if present) into `IPRQuadrantDiagram`.
   - Render the new `Mark Teeth` button next to `Select & Assign Stages` (mutually exclusive — picking one cancels the other).
   - Persist `toothMarkers` inside `data_json` when saving the section.

3. `src/pages/ReportView.tsx`, `src/pages/JourneyView.tsx`, `src/pages/PatientDetail.tsx`
   - Pass `toothMarkers={section.data_json.toothMarkers}` and derive `extractions` from it so the read-only diagram shows the same colours.

4. `src/index.css` + `tailwind.config.ts`
   - Add four HSL tokens (`--tooth-missing`, `--tooth-attachment`, `--tooth-button`, `--tooth-complex`) and tailwind colour aliases. No raw hex in components.

5. `src/lib/csv-parser.ts`
   - Tiny helper `extractionsFromMarkers(markers): { maxilla: string[]; mandible: string[] }` so existing extraction-aware consumers (movement chart, contact-gap logic) get a single source of truth when `toothMarkers` is present.

## Out of scope

- No DB migration (uses existing `jsonb`).
- No changes to `ToothMovementChart` colouring (it already hides extracted teeth via `extractions`).
- No changes to case-request / clinic procedures / fee logic.
- No changes to the contact-selection / Assign-Stage flow other than making the two modes mutually exclusive.

## QA checklist

- Upload the user's CSV (14/24/34/44 extracted) → all four render as black ✕ boxes automatically; lower-arch contacts 43–45 still show IPR correctly.
- Toggle `Mark Teeth`, multi-select 16 + 26, choose `Attachment` → both teeth show grey 70%-opacity backgrounds; save plan; reload; markers persist.
- Mark 36 as `Missing` manually → contact 35–36 and 36–37 collapse to black ✕ gaps.
- Open the same plan in ReportView / JourneyView / PatientPortal share view → identical marker rendering, no toolbar.
- Mobile view: tooth chips render markers; toolbar wraps; no overflow.
