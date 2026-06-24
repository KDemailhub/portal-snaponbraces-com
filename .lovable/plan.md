## Problem

When you click **Edit** on a Plan Preset (or any preset that uses the section/element builder), the slide-over opens with the correct name and linked service, but the FormBuilder shows "No sections yet" — the existing sections and elements are not displayed. As a result, editing always feels like starting over and saving wipes the preset's previous structure.

Root cause: `src/components/preset/FormBuilder.tsx` seeds its internal `useState(sections)` from `normalizeFields(value)` only on **mount**. The Sheet mounts FormBuilder before `loadPresetForEdit` has hydrated `newFields` from the row, so the prop change after mount is ignored. The same stale-state issue causes "Save as new" to silently overwrite the original.

## Fix Plan (small, focused, no behaviour changes elsewhere)

### 1. Make FormBuilder a controlled component
`src/components/preset/FormBuilder.tsx`
- Remove internal `useState` for sections. Derive `sections` directly from `normalizeFields(value)` each render.
- `commit(next)` now just calls `onChange(next)` — parent owns the source of truth.
- Result: opening Edit on any existing preset immediately renders every saved section + element with full configuration (label, type, required, options, help text, conditional visibility, linked service, etc.), exactly as stored. Adding/removing/renaming continues to work because each edit flows through `onChange` → `setNewFields` in `PresetForms.tsx`.

### 2. Add explicit "Save as new" alongside "Update"
`src/pages/PresetForms.tsx` (Plan Presets tab + Consent Templates tab + Request Types tab where `editingPresetId` is set)
- When `editingPresetId` is set, show two buttons: **Update <Type>** (current behaviour) and **Save as new** (inserts a new row with the current name+sections, leaves the original untouched, then loads the new row for further edits).
- Implementation: small helper `saveAsNew()` that clears `editingPresetId`, suffixes name with " (copy)" if it collides, calls existing `addPreset()`, then re-selects the inserted row.

### 3. Confirm section-rename → downstream rendering already works (no code change)
Spot-checked:
- `flattenForLegacy()` already stamps `section_title` onto every element it emits.
- `PlanEditor.tsx` renders each plan field's caption as `"<section_title> — <element label>"` (line 273–277) and stores `section_title` back into `plan_sections.data_json.element` (line 289) so shareable plan/phase/journey public views (`JourneyView`, `PatientPortalPublic`, `get-shared-report`) read the renamed title verbatim — no migration needed.
- Catalogue XLSX export/import already round-trips `fields_json` end-to-end, preserving sectioned shape.

### 4. Untouched on purpose
- Aligner tracking, AppointmentCalendar, change-request loop, notification routing, email infra (`info.inkd.snaponbraces.com`), RBAC, relational nav, tags/chips — none of these read FormBuilder internals; only the Edit-Preset rendering bug is fixed. No DB migration, no schema change.

## Acceptance Checklist

1. Open Catalogue → Plan_Presets → Edit "Orthodontic Plan" → slide-over shows all original sections with their elements and config.
2. Rename "Feasibility" → "Clinical Feasibility", click **Update**. Reopen plan in Workbench → caption reads "Clinical Feasibility — …". Public share link of the published plan shows the same renamed title.
3. Click **Save as new** on the same edit → new "Orthodontic Plan (copy)" appears in the list; original unchanged.
4. Create/edit Consent Template and Request Type the same way — same fix applies because they reuse FormBuilder.
5. Aligner tracking, Calendar, notifications, share links, and `info.inkd.snaponbraces.com` config remain unchanged.

## Files Touched

- `src/components/preset/FormBuilder.tsx` — turn into controlled component (remove internal state).
- `src/pages/PresetForms.tsx` — add `Save as new` button next to the existing Update button on Plan Presets / Consent / Request Type editors.

No migrations, no edge function changes, no `.env`, no `supabase/config.toml` changes.
