## Goals

Four targeted fixes to the Clinical Workflow chart + presets so the new layered chart stops feeling cluttered, works on mobile, exposes per-tooth context in the ledger, and gets a proper colour field on presets.

---

### 1. Ledger entries show teeth numbers

**Problem.** Ledger rows like "Finding · jhgfjh" don't say which teeth the finding was filed against, so reconciliation is blind.

**Fix.**
- DB-side: update the trigger that writes to `patient_notes` from `clinical_findings` / `procedure_records` so the inserted row carries `tags.tooth_numbers` (array) and appends `" · teeth: 21, 22, 23"` to `body` when teeth exist. Migration only touches the trigger function — no schema change.
- UI-side: `PatientNotesLedger.tsx` reads `tags.tooth_numbers` and, when present, renders small Palmer chips (`#21`, `#22`, …) under the body. Falls back gracefully when older rows have no tags.
- Same chips also rendered in the embedded reconciliation strip under the chart.

### 2. Mobile-compatible dental chart

**Problem.** At 390 px the 16-tooth row overflows; the "⋯" trigger is too small for thumbs; quadrant chips wrap awkwardly.

**Fix in `ClinicalToothChart.tsx`** (visual only, no API change):
- Switch each arch to a **2-row layout on mobile** (right quadrant on row 1, left quadrant on row 2, midline shown as a heading divider). Desktop keeps the single-row split.
- Increase tooth body to `w-10 h-11` on mobile, `touch-manipulation`, drop the per-tooth "⋯" chip on mobile entirely (see #3).
- Quadrant/arch chips collapse into a `Sheet` triggered by a single "Select…" pill on mobile.
- Popover uses `side="bottom"`, `collisionPadding={12}`, `w-[calc(100vw-1.5rem)]` on mobile.
- Legend wraps to two rows with `gap-y-1`.

### 3. Remove the per-tooth "⋯" clutter — reuse the existing tab pattern

**Problem.** Every one of 32 teeth shows a "⋯" trigger; the chart looks like a stack of ellipses.

**Fix.**
- Drop the always-visible "⋯" chip entirely.
- **Single tap on a tooth** = toggle into `selectedTeeth` (as today).
- **Long-press (mobile) / right-click or `⋯` button in the chart header (desktop)** opens the tab-aware popover for the currently selected teeth (multi-tooth aware). One menu, not 32.
- Add a sticky **action bar** above the chart that appears whenever `selectedTeeth.length > 0`:
  ```
  3 teeth selected   [Add finding] [Add to plan] [Mark done] [Clear]
  ```
  Buttons are gated by the active sub-tab (Findings / Plans / Execution) just like the old toggle behaviour — restores the familiar muscle memory.
- Per-tooth context is still available via hover tooltip (unchanged) and via the action bar after selecting it.

### 4. Colour field on presets + end-to-end wiring

**Problem.** `clinical-color-map.ts` already reads `presets.mappings.color`, but Preset Forms UI has no field to set it, so colour is always hash-derived and the user can't fix collisions.

**Fix.**
- `src/pages/PresetForms.tsx`: for presets of type `service`, `procedure`, `fee` (and the relevant clinical preset categories), add a **Colour** picker in the preset editor (native `<input type="color">` + 12-swatch shortcut from the palette in `clinical-color-map.ts`). Saves to `mappings.color` as HSL string. Validates that HSL string is well-formed.
- `useClinicalColorMap` already invalidates on `presets` changes via React Query; add an explicit `queryClient.invalidateQueries(['clinical','presets','service-and-procedure'])` on preset save so chart updates instantly.
- Surface the same colour in:
  - `ClinicalToothChart` (already)
  - `ClinicalFindingsPanel` and `TreatmentPlanOptionsPanel` chip swatches (small dot left of preset name in pickers) — read from the shared hook.
  - Billing line-item chip in invoices when a preset id is present (read-only dot, no logic change).
- Conflict-detection note: when two presets resolve to the same colour (override or hash collision), `PresetForms` shows an inline "⚠ Same colour as: X" hint so the user can pick a different swatch.

---

## Files

- `supabase/migrations/<timestamp>_ledger_tooth_numbers.sql` — trigger update only.
- `src/components/PatientNotesLedger.tsx` — render tooth chips from `tags.tooth_numbers`.
- `src/components/clinical/ClinicalToothChart.tsx` — mobile layout, remove per-tooth "⋯", add sticky action bar, long-press handler.
- `src/components/clinical/ClinicalWorkflowPanel.tsx` — pass `onQuickAction` and `activeTab` through to the action bar; remove legacy in-panel grid (dead code after refactor).
- `src/pages/PresetForms.tsx` — Colour field + swatch picker + duplicate-colour hint.
- `src/components/clinical/ClinicalFindingsPanel.tsx`, `TreatmentPlanOptionsPanel.tsx` — small colour dot in preset/option chips (read-only).
- No changes to `clinical-color-map.ts`, `useClinicalColorMap.ts` (already support overrides).

## Out of scope

- Lasso/drag selection on the chart.
- Per-user colour preferences.
- Backfilling old `patient_notes` rows with tooth numbers (only new rows get them; historical entries remain as-is).

Proceed?