
Fix the media flow by making current plan media the single source of truth, then syncing that state to sharing, assets, and archives.

1. Diagnose and remove the current mismatch
- The editor, public share links, and Global Assets are not using the same recovery logic.
- Public shares can still “repair” media from old storage files, which is why deleted images can reappear.
- The editor/read-only plan view only trusts `plan_sections.file_url`, so legacy/broken rows show nothing even though old files still exist in storage.

2. Stabilize media identity in plans
- In `src/pages/PlanEditor.tsx`, stop relying on `section_type + sort_order` as the effective media identity.
- For each image/video/audio section, persist a stable media key inside `data_json` and store the exact storage path there too.
- When saving:
  - keep existing permanent media if unchanged
  - upload replacements to a stable unique path
  - update `file_url` + `data_json.storage_path`
  - never let deleted/reordered sections accidentally reuse old storage files

3. Make existing media visible again in edit and read-only plan views
- Add a shared media resolver helper (new utility file) used by the editor and project pages.
- On `loadPlan`, normalize all media sections:
  - use valid `file_url` if present
  - else rebuild from saved `storage_path`
  - else use a strict legacy fallback only for that exact section
- This will make existing images/audio/video appear again in both edit mode and normal plan visibility.

4. Fix public shared links so they show only current media
- Update `supabase/functions/get-shared-report/index.ts` to resolve media from the exact current section metadata first (`storage_path` / stable media key).
- Remove the loose “first folder with matching sort_order” behavior that can resurrect deleted files.
- Keep legacy fallback only as a narrow compatibility path, not as the primary source.
- `ReportView.tsx` and `JourneyView.tsx` will continue consuming the normalized payload from the function.

5. Sync report/plan media into Global Assets properly
- Mirror plan media into the existing `assets` table whenever media is saved/updated, using the current project/plan context.
- Store enough linkage with existing fields (case/project id + related plan id + stable media key) so the asset row represents the live media item.
- Update `GlobalAssets.tsx` and the project Assets tab in `PatientDetail.tsx` to prefer these asset rows for plan media and only use direct `plan_sections` as legacy fallback.
- Keep phase/project context badges intact so media remains traceable in the relational flow.

6. Make deleted media visible in Archives and safe to restore/delete
- When a media section is removed from a plan/report, soft-delete its mirrored asset row instead of losing all trace of it.
- Update `AdminArchives.tsx` so removed plan/report media appears there clearly as archived assets.
- Restore should only restore the asset record, not silently reattach deleted media back into an active report unless explicitly re-added.
- Permanent delete should remove the archived asset record cleanly so old deleted media is not surfaced again by app logic.

7. Protect consistency and avoid corruption
- Do not widen public data access; public sharing stays behind the existing backend function.
- Preserve current `plan_sections` structure; use existing `data_json` for media metadata instead of overhauling tables.
- Deduplicate assets by stable media identity, not only by URL, so replacements do not create confusing duplicates.
- Ensure current media, public shares, Global Assets, and Archives all reflect the same state.

Files to update
- `src/pages/PlanEditor.tsx`
- new shared media utility in `src/lib/`
- `supabase/functions/get-shared-report/index.ts`
- `src/pages/ReportView.tsx`
- `src/pages/JourneyView.tsx`
- `src/pages/GlobalAssets.tsx`
- `src/pages/PatientDetail.tsx`
- `src/pages/AdminArchives.tsx`

Expected result
- Admin can see already attached images/video/audio again while editing.
- Public report/journey links show only the latest current media.
- Deleted old media no longer reappears.
- All report/plan media shows in Global Assets with correct context.
- Removed media becomes visible in Archives for restore/permanent delete without corrupting live plans.
