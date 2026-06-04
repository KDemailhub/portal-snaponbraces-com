# Fix: "N.forEach is not a function" on service select (Case Request)

## Root cause (confirmed)

`src/pages/CaseSubmission.tsx:113` calls:

```ts
((preset as any).fields as any[] | undefined)?.forEach(...)
```

In the DB many `presets.fields` rows are stored as JSON **objects** (e.g. the "Orthodontic Cephalometric…", "Single arch Aligner Plan", "Refinement", etc. presets — confirmed via `jsonb_typeof`). Optional chaining only guards `null/undefined`; an object exists, so JS calls `object.forEach`, which is `undefined`, hence the minified `N.forEach is not a function` thrown the moment `buildItemFromPreset` runs from the Service Picker.

The same data feeds `getItemSpec()` — that helper already guards with `Array.isArray(...) || []`, so the crash is isolated to this one call site, but the underlying shape inconsistency is a latent risk.

## Fix

1. **Patch the crash site** — replace the unsafe cast in `buildItemFromPreset` with an `Array.isArray` guard so non-array `fields` (object/null/string) are simply ignored:

   ```ts
   const rawFields = (preset as any)?.fields;
   if (Array.isArray(rawFields)) {
     rawFields.forEach((f: any) => {
       if (f && f.default !== undefined && f.label) defaultParams[f.label] = f.default;
     });
   }
   ```

2. **Normalize at the source** — in `src/lib/preset-catalog.ts` (where presets are loaded), coerce `fields` to `[]` when it isn't an array, so every downstream consumer gets a consistent shape. This kills the class of bug, not just this instance.

3. **Defensive sweep** — re-scan call sites that iterate JSONB-shaped data and might similarly assume array form. Already audited `ParameterChart`, `ServicePickerCombobox`, `PatientResolver`, `VoiceCaseCapture`, item-spec — only the one site is unsafe today. Add `Array.isArray` guards to any others surfaced during the sweep (e.g. `tags`, `tooth_selection`, `parameters` reads in `CaseSubmission` and `SubmittedItemsCard`) so a malformed row never crashes the screen.

4. **Verify** — reload Case Request, pick each of the previously-broken presets ("Orthodontic Cephalometric…", "Refinement", "Single arch Aligner Plan", etc.), confirm the row inserts cleanly and the parameter chart renders. Run `vitest` (15/15 baseline) and `tsc --noEmit` clean.

## Files to edit

- `src/pages/CaseSubmission.tsx` — guarded `buildItemFromPreset`, plus any sibling unsafe iterators surfaced during the sweep.
- `src/lib/preset-catalog.ts` — coerce `fields` to array on load.
- (Optional, only if sweep finds them) `src/components/case-submission/ParameterChart.tsx`, `SubmittedItemsCard.tsx` — add `Array.isArray` guards on `tags`/`tooth_selection` reads.

No DB migration, no edge-function change, no UI/UX change — purely a stability fix.
