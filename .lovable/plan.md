## Why the tabs still say "Feasibility / IPR / Movement / Video"

That plan was created before the builder-meta wiring existed, so its `plan_sections.data_json._builder.section_title` is empty. `PlanContentTabs` falls back to the hardcoded `TYPE_LABELS` map. New plans created after the rename already inherit the renamed titles — only legacy rows show stale labels.

## Fix Plan

### 1. Live overlay from the linked preset (no DB migration)

**`PlanContentTabs`**
- Accept a new optional prop `presetFields?: unknown` (raw preset `fields`).
- Build an ordinal map: for each `section_type` (`ipr`, `movement`, `feasibility`, `image`, `video`, `audio`, `tooth_chart`, `model_analysis`, `cephalometric`, `table`, `form`) collect the ordered list of builder sections that contain an element producing that type (using `normalizeFields` + the `BuilderElementType` → plan `section_type` table that already lives in `PlanEditor.applyPresetSections`).
- When a plan section has no `_builder.section_title`, look up `map[section_type][indexOfThatTypeInPlan]` and use the builder section's title.
- Element-id match takes precedence over ordinal when `_builder.element_id` exists.

**Resolve the preset id where the tabs are rendered**
- `PlanEditor.tsx` view mode: it already knows `selectedPresetId` and loads `planPresets`; pass that preset's `fields` straight into `PlanContentTabs`.
- `PatientDetail.tsx` view mode: for each plan, try (a) `JSON.parse(plan.notes).plan_preset_id`, (b) the request-type → plan-preset chain already used in `autoLoadPresetFromPhase`, (c) fall back to no overlay. Memoize per-plan so we don't refetch on every render.
- `JourneyView.tsx` / share-link reader: same resolution, executed once per plan on load and cached in component state.

### 2. Persist the fix when the user edits the plan

**`PlanEditor`**
- When a plan loads and `selectedPresetId` resolves, run a one-time reconciliation: for each loaded section without `_builder.section_title`, write the overlay value into `data_json._builder.section_title` and `data_json.section_title` in local state only (no auto-save).
- Add a small "Sync section names from preset" button next to the preset selector in edit mode that does the same and immediately triggers `savePlan()`. This persists the fix for any older plan with a single click.
- Existing `applyPresetSections` already writes `_builder` correctly for new applications — no change needed.

### 3. Thumbnail change for Projects and CRM Users

**Project (patient) thumbnail**
- `EntityAvatar` already reads from `thumbnail-resolver`. Add an inline "Change thumbnail" action: on hover/long-press over the avatar in `PatientDetail` header and `Dashboard` card/list rows (admin/editor roles only) show a pencil overlay.
- Clicking opens a `Sheet` with two tabs:
  - **Upload new** — single file picker, uploads through existing `uploadAsset` with tags `['thumbnail', 'patient:<id>']`, then sets `patients.thumbnail_asset_id`.
  - **Pick from media** — grid of all media linked to that patient (`assets` filtered by `entity_links` to the patient), single-select.
- `thumbnail-resolver.ts`: prefer `patients.thumbnail_asset_id` first, then the existing star/pin/extra-oral fallback chain (unchanged).
- DB: add nullable `thumbnail_asset_id uuid` column to `patients`; no policy change (already covered by existing patient RLS).

**CRM user (people / orgs) thumbnail**
- `crm_people` and `crm_orgs` get the same `thumbnail_asset_id` column + the same Sheet UX from the CRM entity drawer header.
- `EntityAvatar` reads it via the resolver for CRM rows.

### 4. Cross-module wiring touchpoints (verified, no extra changes needed)

- **Shared plan/phase/journey links** — already render through `PlanContentTabs`; the new overlay flows through automatically once the preset id is resolved on the public share endpoint (`get-shared-report`/share-token reader passes preset fields when available).
- **Catalogue → Presets** — `usePresetsLive` already triggers re-render of plan editors when presets are edited; the overlay re-resolves live.
- **Financials / Billing** — `linked_service_preset_id` on elements is unaffected.
- **Production / Work orders** — section captions are display-only; production job linkage uses element ids, unaffected.
- **Appointments / Calendar** — no section-title dependency.

### 5. Files to change

```text
src/components/plan/PlanContentTabs.tsx     # presetFields overlay + ordinal mapper
src/pages/PlanEditor.tsx                    # pass presetFields in view mode, add Sync button + reconciliation
src/pages/PatientDetail.tsx                 # resolve preset per plan, pass to tabs
src/pages/JourneyView.tsx                   # same resolution for journey/phase view
src/lib/thumbnail-resolver.ts               # prefer thumbnail_asset_id
src/components/EntityAvatar.tsx             # editable overlay button
src/components/ThumbnailPickerSheet.tsx     # NEW — upload + pick-from-media
src/pages/PatientDetail.tsx                 # wire ThumbnailPickerSheet into header
src/pages/CRMHub.tsx                        # wire ThumbnailPickerSheet into CRM drawer
supabase/migrations/<new>.sql               # add thumbnail_asset_id to patients, crm_people, crm_orgs
```

### Risks / Notes

- The overlay only kicks in when the preset still exists; if a preset was deleted, legacy plans keep showing the hardcoded fallbacks (acceptable; "Sync" button is unavailable).
- The reconciliation does not auto-save to avoid surprise writes — the user must press Save or Sync.
- Thumbnail upload reuses existing asset/RLS plumbing; no new storage policies.

Approve to proceed and I'll ship the migration first, then the code in one pass.