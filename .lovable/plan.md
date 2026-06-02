
## Goal

1. Preserve the IPR "click tooth-number → popover menu" interaction and make it work cleanly on mobile.
2. Bring the same pattern to the **Clinical Workflow** chart so a clinician sees the current state of every tooth (findings + planned + executed treatments) at a glance, and clicks any tooth to capture more — with the popover content adapting to the active tab (Findings / Plan / Execution).
3. Wire the colour scheme to **user-extensible presets** so any clinician-added finding code or chargeable service appears in the popover with its own colour.
4. Make sure the chart stays in sync across every clinical surface and connected module.

## Part 1 — Mobile-friendly tooth popover (preserve IPR behaviour)

Edit `src/components/clinical/IPRQuadrantDiagram.tsx` (`ToothHeaderCell` only — no API change):

- Tap target ≥ 32×32, `touch-manipulation`, focus ring visible.
- `PopoverContent` gets `side="bottom" align="center" collisionPadding={8}` and `w-56 max-w-[calc(100vw-2rem)]` so it never overflows on a 360px screen.
- On mobile (via `useIsMobile`) rows render as 40-px full-width buttons with the colour swatch on the left; current selection shows a check on the right.
- Same component, same callers (`PlanEditor`, `JourneyView`, `ReportView`, `PatientDetail`) — zero prop changes.

## Part 2 — Unified Clinical Tooth Chart

New shared component `src/components/clinical/ClinicalToothChart.tsx`, built on the existing `PalmerToothPicker` so geometry, arch curves, deciduous toggle, Shift-range, and Full-Upper / Full-Lower buttons are reused, not reinvented.

### Always-on overlay (the "current situation" legend)

Each tooth is rendered as layered visual derived from data already loaded in `ClinicalWorkflowPanel` (`findings`, `procedures`) plus the preset catalogue — no new tables.

```text
 ┌──────────┐   border  = severity of worst active finding
 │ 16       │   fill    = colour of dominant procedure / finding preset
 │ ● ◐ ▲    │   glyphs  = per-category markers (ortho annotations, etc.)
 └──────────┘
```

| Layer | Encoding | Meaning |
|---|---|---|
| Border colour | semantic red / amber / slate | Finding severity (severe / moderate / mild) |
| Fill — solid | preset colour | Procedure **completed** |
| Fill — dotted (stroke-dasharray) | preset colour | Procedure **planned / in-progress** |
| Diagonal hatch overlay | warning | Reconciliation conflict (finding ↔ plan ↔ execution disagree) |
| Glyph ● black | dot | Missing / extraction |
| Glyph ◐ magenta | half-circle | Complex movement (ortho) |
| Glyph ▲ grey | triangle | Attachment / button (ortho) |

Conflict hatch reuses the existing `src/lib/conflict-resolver.ts` output.

### Click behaviour (tab-aware)

The chart accepts the current workflow tab (`findings | plan | execution`).

- **Tap a tooth body** → toggles it in the shared `selectedTeeth` set already wired in `ClinicalWorkflowPanel`.
- **Tap the small number chip above the tooth** → opens a Radix `Popover` (same pattern as IPR), scoped to the active tab.

Popover content per tab:

- **Findings tab** — searchable list of ICD-10 codes from `clinical_codes` (the existing `useClinicalCodes` hook), plus a "Common findings" pinned section. Each row carries the preset colour swatch. Picking one creates a new finding for the selected teeth with that severity, and the tooth immediately repaints. "Open full form" focuses `ClinicalFindingsPanel` with teeth pre-filled.
- **Plan tab** — searchable list of `presets` where `type = 'service'` (already loaded for case requests) plus any procedure presets. Picking one adds a dotted-fill procedure record in `planned` state and links it to the current treatment plan option.
- **Execution tab** — list of `planned`/`in_progress` procedures touching that tooth; tap to advance status (planned → in_progress → completed) and the fill flips from dotted to solid in place.
- Always available: "Select arch", "Select quadrant (UR/UL/LR/LL)", "Annotate (missing / complex / button / attachment)", "Clear annotations".

Shift-click range and the existing tooltip-on-hover history (per-tooth findings + procedures + timestamps from `toothInfoMap`) stay exactly as today.

### Arch / quadrant chips (especially helpful on mobile)

Row above the chart: `UR | UL | LR | LL | Upper | Lower | Full mouth | Clear`. Each writes to the same `selectedTeeth` state.

### Sticky multi-select across tabs

Selecting teeth in Findings and switching to Plan keeps the selection, so the same teeth can immediately receive a procedure assignment.

## Part 3 — Colour mapping via presets (user-extensible)

The colour of each finding/service tile is **not hard-coded**. New small helper:

`src/lib/clinical-color-map.ts`

- Derives a stable colour per ICD-10 code and per service preset (`presets` row id).
- If a preset row already has a `color` (or `meta_json.color`) the helper uses it verbatim; otherwise it hashes the code/id to a curated HSL palette so new entries are immediately distinguishable.
- Surfaced via a `useClinicalColorMap()` hook so the chart, the popover swatches, the per-tooth tooltip, and the legend strip all share one source of truth.
- A tiny "Edit colour" affordance in the popover (admin/clinic-owner only, gated by existing permissions) writes `meta_json.color` back to the preset so the choice persists for the whole clinic.

This means: any finding code or chargeable service the clinic adds via Preset Management automatically becomes a clickable, colour-coded option on the tooth — no developer change required.

## Part 4 — Wiring across clinical & connected modules

`src/components/clinical/ClinicalWorkflowPanel.tsx`:
- Replace the inline tooth grid with `<ClinicalToothChart … activeTab={activeTab} selectedTeeth={selectedTeeth} onSelectedTeethChange={setSelectedTeeth} />`.
- Pass already-loaded `findings`, `procedures`, and the conflict set.
- Existing per-tab panels (`ClinicalFindingsPanel`, `TreatmentPlanOptionsPanel`, `ProcedureExecutionInline`) keep their `externalSelectedTeeth` contract — no change needed for them.

Other surfaces wired to the same `ClinicalToothChart` in **read-only** mode (so the visual language is identical everywhere a clinician looks at a project):
- `src/pages/PatientDetail.tsx` — overview tab tooth strip.
- `src/pages/JourneyView.tsx` — patient journey snapshot.
- `src/pages/ReportView.tsx` — exported plan/journey reports.
- `src/pages/PatientPortal.tsx` & `PatientPortalPublic.tsx` — show fill (planned/done) without popover.
- `src/components/quick-capture/ClinicalProposalDialog.tsx` & `AICaptureReviewDialog.tsx` — picker uses the same chart so AI-suggested teeth show in the same colours as eventual saved entries.
- `src/lib/case-pdf.ts` — render the chart into the PDF via the read-only mode.

Connected modules (no logic change, only consistency):
- Case-request items in `case-submission/CaseItemEditor.tsx` already use `ToothChartSelector`; the colour map for service presets becomes shared, so a tooth selected for a "Crown" item lights up the same colour in the clinical chart later.
- Billing / invoice line items derived from procedure_records inherit the same colour for the per-line dot used in the print engine — purely a styling pass-through.

Barrel: add `ClinicalToothChart` to `src/components/clinical/tooth/index.ts`.

## What stays exactly the same

- Orthodontic plan IPR diagram (combined CSV parser, per-tooth annotations, "no IPR" placeholder row, popover menu) — only the popover's responsive sizing changes.
- Hover tooltips, reconciliation ledger drawer, per-tab forms, audit/history popovers.
- All existing tooth annotations (Missing/Extraction, Complex Movement, Button, Attachment) with the same colours and the same `data_json.toothAnnotations` storage.

## Out of scope (call out)

- New DB columns or migrations — none needed; `presets.meta_json` already exists for the optional colour override.
- Drag-to-lasso selection on the SVG — quadrant chips + shift-range cover the common case; can be added later.
- Per-user colour preferences (vs. per-clinic) — defer.

## Files touched

- `src/components/clinical/IPRQuadrantDiagram.tsx` — mobile-friendly popover only.
- `src/components/clinical/ClinicalToothChart.tsx` — **new**, wraps `PalmerToothPicker`, adds the legend/popover layer.
- `src/lib/clinical-color-map.ts` + `src/hooks/useClinicalColorMap.ts` — **new** shared colour source.
- `src/components/clinical/ClinicalWorkflowPanel.tsx` — swap inline grid for `ClinicalToothChart`, pass `activeTab`.
- `src/components/clinical/tooth/index.ts` — export new component.
- Read-only consumers: `PatientDetail.tsx`, `JourneyView.tsx`, `ReportView.tsx`, `PatientPortal.tsx`, `PatientPortalPublic.tsx`, `quick-capture/ClinicalProposalDialog.tsx`, `quick-capture/AICaptureReviewDialog.tsx`, `lib/case-pdf.ts` — all swap to `ClinicalToothChart readOnly`.

## Acceptance checks

- IPR tooth-number popover opens and is fully usable at 360×800.
- In Clinical Workflow, switching tabs changes the popover content but keeps the selected teeth.
- Adding a new ICD-10 code or a new service preset immediately makes it pickable on the tooth, with its own colour.
- Marking a procedure complete in Execution tab flips the tooth fill from dotted to solid without a reload.
- Same patient viewed from PatientDetail, JourneyView, Report, and Portal shows identical tooth colours.
