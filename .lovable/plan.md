## Diagnosis

### 1) Tab labels get "messed up" (Rhea Nair project, shared links)
`PlanContentTabs.resolveSection` has 5 fallback layers. When a plan's source preset is resolved, tabs correctly show preset section titles (Analysis / Feasibility / Images / Simulation / Table — as in Ruqaiya's project). When resolution fails, it falls back to `builderSectionTitle()` which reads `data_json._builder.section_title` / `data_json.section_title` / `element.section_title` — and older plan rows saved these values from the *element caption* ("Option A — Mandibular advancement…"), not the parent section title. That is what surfaces as garbage tabs.

The shared-report edge function also tries to auto-detect a preset via scoring — for plans whose original preset was deleted / renamed / cloned, no preset scores > 0, `presetFields` is empty, and the same bad fallback path kicks in.

### 2) Tab order changes
Groups are keyed by first-encounter section, but the map iteration order depends on which `plan_sections.sort_order` value each element had at save time — not the preset's current section order. So renaming/reordering sections in a preset never re-orders tabs in existing plans.

### 3) PDF shows in shared link but not in app / edit mode
`PdfEmbed` fetches the URL, verifies `%PDF` header, then renders via a blob URL. In shared mode `src` is already a signed public URL fetched with no auth. In app mode `src` is a storage path that goes through `useAssetUrl`; when the path came from a form-field save (`pdf_doc`), the value is stored under `data_json.value` (object with `file_url`) but the `<PdfEmbed src=…>` call sites in `PlanEditor.renderFormField` pass `section.file_url` OR `attachment.file_url` — inconsistently. On saved rows `section.file_url` is null and `attachment.file_url` is the storage path (or, on some rows, a stale `blob:` URL saved before the earlier fix). Result: `useAssetUrl` returns null → "No PDF uploaded yet" / empty player.

### 4) Runtime error `Cannot read properties of null (reading 'cached')`
Reported in current session; almost certainly the new realtime `presets` subscription in `PatientDetail` calling `resolvePresetFieldsForPlans` and setting state on unmounted component, or reading `cached` off a null lookup — needs a null guard.

---

## Plan (only what the user asked)

### Fix A — Tab labels always follow the preset (no more element-label leakage)
`src/components/plan/PlanContentTabs.tsx`
- Rewrite `resolveSection` priority to:
  1. `overlay.bySectionId[sectionId]` → preset section title.
  2. `overlay.byElementId[elId]` → preset section title.
  3. Element-type → first matching preset section title (`overlay.byType`).
  4. Only if the preset was resolved AND none matched: fall back to `builderSectionTitle`.
  5. If no preset overlay at all: use `tabFallback(section.section_type)` (Analysis / Images / etc.) — never emit an element-label as a tab.
- Drop the label-based dedupe (it hides misgroupings). Group strictly by preset-section id (or type when no overlay).

### Fix B — Preserve preset section order in tabs
Same file:
- Build a `presetOrder` array from `normalizeFields(presetFields)` (section titles in preset order).
- After grouping, sort `groups` by `presetOrder.indexOf(label)`; items not in the preset go last in their original order. Remarks tab stays at the end.

### Fix C — Stop saving element captions as `section_title`
`src/pages/PlanEditor.tsx`
- Audit `builderMetaFor`, `withBuilderMeta`, and the save path (~lines 295–390 and 535–555) so `_builder.section_title` / `data_json.section_title` receive the *preset section* title from `sec.section_title` — never the element label. Where the current code copies `f.section_title` from a per-element form definition, resolve it to the parent preset section title instead (looked up via `presetFields`).
- Add a small one-shot self-heal on plan load: if `data_json._builder.section_title` doesn't exist in the resolved preset's section titles, blank it so the overlay drives the tab.

### Fix D — Broaden preset auto-match on shared reports (so overlay actually loads)
`supabase/functions/get-shared-report/index.ts`
- Lower the required score to 1 (currently anything > 0 wins but only if `wanted` matches; add a `title:` bonus and match on normalized/collapsed titles).
- If still unresolved, do not send a partial `presetFieldsByPlan` entry — leave it undefined so the client uses Fix A's "no preset overlay" branch (type-based tabs), not the caption fallback.

### Fix E — PDF renders in app + edit mode
`src/pages/PlanEditor.tsx` (`renderFormField` for `pdf_doc`, ~line 2496) and `src/components/plan/PlanContentTabs.tsx` (`renderFormField`)
- Normalize the attachment shape once: `const attachmentPath = value?.storage_path || value?.file_url || section.file_url`.
- Strip any legacy `blob:` / `data:` values (already excluded in `asset-url.ts`, but the editor still passes them; treat as empty).
- Pass the normalized path to `PdfEmbed`; if the fetch-blob path fails (e.g. auth-header requirement on signed URL), fall back to a direct `<iframe src={resolvedSrc}>` before the "unavailable" state — matches how the shared page works.
`src/components/PdfEmbed.tsx`
- On `fetch()` failure or non-PDF header, try `<iframe src={resolvedSrc}>` once before showing the error card.

### Fix F — Runtime error `reading 'cached'`
`src/hooks/useRealtimePatient.ts` or the new `presets` subscription in `PatientDetail.tsx`
- Guard the `.cached` access with `?.` and null-check the subscription callback; ensure `setPlanPresetFields` isn't called after unmount (bail on stale ref).

### Verification
- Typecheck.
- Playwright: load `/plan/b3d25438-fa37-4190-a6b0-a83051af294c` (app mode) — screenshot tabs order and PDF preview.
- Load a shared journey URL for the same phase — screenshot tabs order.
- Compare Rhea Nair vs Ruqaiya Dewji plans and confirm both show identical Analysis / Feasibility / Images / Simulation / Table order.

## Technical notes
- Tab-label overlay is a pure client concern; no DB migration.
- Fix C's self-heal only rewrites `data_json._builder` in memory. If we want persistence, we can also patch rows on next save (safe, idempotent).
- Fix E does not change stored data; only rendering.

## Out of scope (until you confirm)
- Backfilling old `_builder.section_title` values in the DB.
- Any changes to editor drag-and-drop reordering (tabs will now always follow the preset — reordering must happen in the Preset).
