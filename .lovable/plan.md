## Plan

### 1) Fix media visibility inside authenticated project views
- Update the authenticated media resolver so project assets render even when the asset row stores an older signed URL instead of a bare storage path.
- Fix the backend storage access helper to recognize both:
  - bare storage paths like `plans/<plan-id>/video/<file>`
  - signed/public storage URLs that contain `/case-files/<path>?token=...`
- Ensure plan-section media uploaded with `caseId: null` is still linked back to the project through the mirrored `assets.case_id` row and can be signed/rendered after opening the project.
- Keep the media cap behavior for global asset browsing, but ensure opening a project is not capped out of showing its own media.

### 2) Correct plan preset section-name wiring
- Treat the Form Builder **section title** as the navigation/tab title, not the element label.
- In shared journey/phase links, use raw plan metadata to resolve the source preset before stripping internal notes for public display.
- In `PlanContentTabs`, when current preset fields are available, make the current preset’s section titles override stale saved `_builder.section_title` values.
- Match titles by stable builder IDs first:
  - `section_id`
  - `element_id`
  - section/type order only as a final legacy fallback
- This avoids the current bug where old saved defaults like `IPR`, `Movement`, `Video` remain, or where element names are accidentally used as section navigation labels.

### 3) Make plan editor saves preserve the right structure
- Ensure newly applied presets persist both section identity and element identity into `plan_sections.data_json._builder`.
- Ensure manually uploaded/parsed content added into a preset-created section preserves the preset section metadata.
- Keep element names/captions visible inside the section content, but never use them as top-level tab names unless there is no section title.

### 4) Backward compatibility for existing plans and links
- Add a safe normalization path for legacy plan sections that only have captions like `Section — Element`.
- Existing shared plan/phase/journey links should update automatically once the source preset can be resolved; no user-visible “sync button” should be required for shared-link tab names.
- Keep a manual sync action in the plan editor only as a repair tool for older malformed plans, not as the primary workflow.

### 5) Production checks
- Validate authenticated project media rendering, shared journey rendering, phase links, and direct plan report links.
- Confirm admin/project users can see media rows and actual image/video/PDF previews where allowed.
- Confirm renamed sections such as `IPR & Dental Data`, `Tooth Movement`, and `Simulation` appear as navigation tabs in app views and shared links.
- Run focused checks for duplicate/misgrouped tabs and media fallback placeholders.