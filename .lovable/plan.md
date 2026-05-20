## Wave 2 — Finish & Harden

### Root cause of the PIN failure
The new `get_patient_portal` RPC references `r.created_at` in the `records` block, but `patient_companion_records` has no such column (only `shared_at`). PostgREST returns `42703 column r.created_at does not exist`, which the client surfaces generically — so after the PIN is verified, the data fetch silently fails and the viewer can't progress. Fix is a one-line ORDER BY change.

---

### 1. Hot-fix portal RPC (unblocks PIN verify + portal load)
- New migration `replace function public.get_patient_portal`:
  - In `records` aggregate, drop `, r.created_at DESC` from ORDER BY → keep `ORDER BY r.shared_at DESC NULLS LAST`.
  - Add `WHERE … AND r.revoked_at IS NULL` so revoked shares disappear.
  - Re-`GRANT EXECUTE … TO anon, authenticated`.
- Sanity: re-run the RPC over `curl` to confirm 200 + JSON.

### 2. Tooth-chart-only plan section
- Extend `plan_sections.section_type` allowlist (CHECK or trigger) to include `'tooth_chart'`.
- `PlanEditor.tsx`:
  - Add a "Tooth chart" choice in the section-type picker.
  - When `section_type='tooth_chart'`, render `<PalmerToothPicker value={data_json.teeth} onChange=…>` (writable for staff); persist as `data_json = { teeth: number[], notation: 'FDI' }`.
- `JourneyView.tsx` + `PatientPortalPublic` plans tab + `get-shared-report` viewer: render the same picker in read-only mode for `tooth_chart` sections.

### 3. Per-service attachments in Case Submission + thumbnails everywhere
- New table `case_service_attachments(id, case_id, service_index int, storage_path, file_name, file_type, uploaded_by, created_at)` with RLS mirroring `cases` via `can_access_case`. Realtime ON.
- `CaseSubmission.tsx` (`CaseItemEditor`): per-row upload button + thumb strip (uses `getAssetUrl`/signed URL).
- `SubmittedCases.tsx` list rows: 1st-image 48×48 thumb badge if attachments present.
- `PlanEditor.tsx` asset upload list & asset gallery: 64×64 thumbs (via `useAssetUrl`).
- `GlobalAssets.tsx` asset list: inline **tag-editing popover** (Edit2 icon) → multi-select chips + free-text add, persist to `assets.tags`.

### 4. Staff "Share to companion" on Aligner module
- `PatientAlignersTab` (component for aligner stages/photos): add a Share2 button per stage photo + per stage; inserts a `patient_companion_records` row (title, file_url, storage_path, asset_id) or upserts an `aligner_progress_photos` row with `source='staff'`. Reuse same helper used in `GlobalAssets`.
- Add realtime subscriptions in `PatientPortalPublic` for `aligner_progress_photos` and `patient_companion_records` filtered by `patient_id` (re-call `reloadPortal()` on change).

### 5. Cleanup & production polish
- `linked_work_order_id` → `linked_service_preset_id`: codebase grep shows the rename is already complete (only deprecated alias remains in `PresetForms.tsx`). Keep alias for one release; no migration needed (no DB column).
- Run `supabase--linter` and fix any new findings introduced by the migrations (search_path on new functions, RLS on new tables).
- Add unit smoke: `src/test/get_patient_portal.test.ts` mocks rpc and asserts non-error path returns `companion_sections`, `branding`, `records`.
- Verify `WatermarkedImage` no-download path: `allow_companion_download === false` ⇒ adds `oncontextmenu="return false"`, `draggable=false`, `user-select:none` (already implemented — just spot-check in viewer).
- Manual QA pass: load `/p/<token>`, enter PIN, toggle sections in `ShareSettingsDialog`, confirm tabs appear/disappear, upload companion photo, see it on staff side.

### Out of scope (Wave 3)
- Notification when companion uploads (event-dispatcher hook).
- Mobile install prompt UX.
- Drawing on top of an image-section's tooth chart.

### Files touched
- `supabase/migrations/<new>.sql` (RPC hot-fix + section_type + case_service_attachments)
- `src/pages/PlanEditor.tsx`, `src/pages/JourneyView.tsx`, `src/pages/PatientPortalPublic.tsx`
- `src/pages/CaseSubmission.tsx`, `src/components/case-submission/CaseItemEditor.tsx`
- `src/pages/SubmittedCases.tsx`, `src/pages/GlobalAssets.tsx`
- `src/components/PatientAlignersTab.tsx` (or equivalent)
- `supabase/functions/get-shared-report/index.ts` (tooth_chart render path)

Approve to proceed; I'll execute in the order above (RPC fix first so the PIN works immediately).