## Goals

1. **Always render both arches** in the combined-CSV IPR view, even if one arch has no IPR rows — show the tooth-number header row so it can be marked.
2. **Add a tooth-marking layer** on the IPR diagram so each tooth number can carry one of four flags rendered as a colored box at 70% opacity:
   - `extraction` / missing → black
   - `button` → blue
   - `complex` (complex movement) → magenta
   - `attachment` → grey
3. **Persist** marks alongside the existing IPR section so they save with the plan, survive reloads, and surface in read-only views (JourneyView, ReportView, share links).
4. **Keep IPR parsing and contact logic untouched** — the new layer is purely additive.

## What changes

### A. Render empty arches

`src/components/clinical/IPRQuadrantDiagram.tsx` — `ArchTable` currently returns `null` when `rows.length === 0`. Replace that with a minimal render: the arch label + the tooth-number header row (still clickable for marks), no data rows. `ArchMobile` gets the same treatment so mobile keeps parity.

Also relax the parent `hasAnyData` check so the diagram renders whenever either arch has teeth (always true) instead of bailing out when both arches have no IPR.

### B. Tooth-mark data model

Marks live inside the existing IPR section's `data_json` so they piggyback on the current save path (no schema migration needed):

```ts
// IPRData additions
toothMarks?: {
  maxilla: Record<string /*FDI*/, ToothMark>;
  mandible: Record<string /*FDI*/, ToothMark>;
};
type ToothMark = 'extraction' | 'button' | 'complex' | 'attachment';
```

Add the type to `src/lib/csv-parser.ts` next to `IPRData`. No parser logic changes — marks are user-entered, not parsed from CSV.

### C. Color tokens

Add four semantic tokens in `src/index.css` (light + dark) and map them in `tailwind.config.ts`:

```
--tooth-mark-extraction: 0 0% 0%;       /* black  */
--tooth-mark-button:     220 90% 55%;   /* blue   */
--tooth-mark-complex:    300 80% 50%;   /* magenta*/
--tooth-mark-attachment: 220 8% 50%;    /* grey   */
```

Used as `bg-tooth-mark-* / 70` (Tailwind opacity modifier = 70% transparency).

### D. Diagram UI

In `IPRQuadrantDiagram.tsx`:

- Accept new props: `toothMarks`, `onToothMarkChange`, `activeMarkType` (current pen color in select mode).
- In the `<thead>` row, wrap each tooth number in a span styled with the mark color when set. When `editable && activeMarkType` is set, clicking the header applies / clears the mark for that tooth + arch (toggle: same color clears, different color replaces).
- Keep contact-cell click behavior exactly as today.
- Add a small inline legend strip for the 4 mark colors.

### E. Assign-Stages panel in PlanEditor

`src/pages/PlanEditor.tsx`, inside the existing `iprSelectMode` block (the blue help panel around line 1402):

- Add a row of 4 toggle chips (Extraction / Button / Complex / Attachment) that drives `activeMarkType` state. "None" deselects so contacts can be selected without marking.
- Pass `toothMarks`, `onToothMarkChange`, `activeMarkType` into `IPRQuadrantDiagram`.
- `onToothMarkChange(arch, fdi, nextMark|null)` updates `iprSections[activeIprIndex].data_json.toothMarks` immutably; existing save path serializes it.
- When the user sets a tooth's mark to `extraction`, also add the FDI to `data_json.extractions[arch]` so adjacent IPR is hidden by the existing logic (and remove from extractions when the mark is cleared, unless the extraction was auto-detected from movement parsing — track origin with a small `manualExtractions` set in `data_json` to avoid clobbering auto-detected ones).

### F. Read-only surfaces

`src/pages/JourneyView.tsx`, `src/pages/ReportView.tsx`, and any public share view that already renders `IPRQuadrantDiagram` get the same `toothMarks` prop wired from `data_json.toothMarks` (no editable flag). No other behavior changes.

### G. Save / load

No DB migration. `plan_sections.data_json` is already JSONB — marks ride along. Existing save in `PlanEditor.savePlan` already serializes the whole `data_json`. Verify the save round-trip after implementation by reloading the plan.

## Out of scope

- IPR parsing, contact pair math, extraction auto-detection — all untouched.
- New tables, RLS, or RPCs.
- Tooth-mark history / per-stage marks (marks are plan-level, like extractions).

## Technical notes

- `ToothMark` is a string union; storing `null` / missing key means "no mark".
- Color tokens are added as HSL triplets per project convention; opacity comes from Tailwind `/70` modifier so it composes with hover / ring states.
- Marks render on the header tooth number, not on contact cells, so they never conflict with the IPR color scale.
- `activeMarkType` is local UI state in PlanEditor; nothing persists about the "active pen".
- Mobile (`ArchMobile`) gets the same header-row mark rendering; the chip palette is the same component since it lives in PlanEditor.