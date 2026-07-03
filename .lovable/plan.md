## Problem

**1. Duplicated tabs in plan view (screenshot)**
Tabs currently show: `Feasibility · Feasibility · IPR Data · IPR · Tooth Movement · Movement · Simulation · Video`.
That's the same section repeated with slight name variants. The intent (and old behavior) is: **one tab per preset section**, and each element inside that section renders as its own block *under* that tab.

Root cause in `PlanContentTabs.tsx`:
- Grouping key is `section:<resolvedTitle>` OR `type:<section_type>`. When the resolver returns a title for one element but not another (or returns different labels for elements in the same preset section), the same visual section splits across two tabs.
- `ipr_combined` elements map to *both* `ipr` and `movement` types, and `resolveSectionTitle` uses ordinal-by-type fallback, so titles drift.
- Element labels (e.g. "IPR Data", "Tooth Movement") are leaking into tab labels instead of remaining inline captions.

**2. Some project assets still not visible inside the project page** even though the same files render in shared links. Needs targeted investigation of `useAssetUrl` / `SignedImage` / RLS on `case-files` for the specific rows that don't render.

## Plan

### A. One tab per preset section (primary fix)

Rewrite the grouping logic in `src/components/plan/PlanContentTabs.tsx`:

1. **Group key = stable preset section id** (`data_json._builder.section_id`). Every element carrying the same `section_id` collapses into one tab, regardless of `section_type` or element type.
2. **Tab label = current preset section title** (from `overlay.bySectionId`), so Catalogue renames flow through instantly. Fall back to stored `_builder.section_title`, then to `TYPE_LABELS[section_type]`.
3. **Dedupe by label** as a safety net for legacy rows without `section_id`: two groups with identical resolved labels merge into one.
4. **Remove the ordinal-by-type fallback** — it's what caused `ipr_combined` to produce two tabs. When a legacy row can't be tied to a preset section, fall back to `section_type` bucket (one tab per type), not per element.
5. **Element labels stay inline** — `sectionContentLabel` continues to render the element label above each block (`Option A`, `Reboot Simulation`, etc.) so users still see the per-element context inside a single tab.
6. Preserve the existing `remarks` pseudo-tab.

Result matches the pre-regression UI: tabs like `Feasibility · IPR · Movement · Simulation · Video · Remarks`, with multiple entries stacked under a tab when the preset section has multiple elements.

### B. Apply the same grouping in shared links

`supabase/functions/get-shared-report/index.ts` renders its own section list. Mirror the section-id-based grouping there so shared journey/phase/plan links show identical tabs to the app.

### C. Asset visibility diagnosis (project view only)

Spawn an investigation to pinpoint why specific asset rows render in shared links but not in the authenticated project page:
- Compare the `file_url` shape for a failing asset vs. a working one (bare path vs. legacy `/object/public/...` vs. signed URL with `token`).
- Verify `extractCaseFilesPath` in `src/lib/asset-url.ts` handles every shape used in the DB.
- Check `case-files` storage RLS: the authenticated user must be allowed via `can_access_storage_path` for the specific `patient_id` folder.
- Check whether `SignedImage`/`SignedVideo` are receiving `null` from `useAssetUrl` (silent `createSignedUrl` failure). Add a one-line dev-only `console.warn` when the resolver returns null so the exact failing paths surface in the console for the user's next report.

Only apply fixes once the failing shape is confirmed — no speculative RLS or bucket changes.

### D. Verification

- Load `/patient/<id>` → Plan tabs match preset sections 1:1, multiple elements stack inside.
- Rename a preset section in Catalogue → refresh plan view and shared link → tab label updates in both.
- Open the shared journey link that previously showed `Feasibility · Feasibility · IPR Data · IPR · …` → confirm collapsed to one tab per section.
- Open a project whose asset was missing → confirm image/video renders; if it still fails, the new warning tells us the exact path/URL to fix.

## Files touched

- `src/components/plan/PlanContentTabs.tsx` (grouping rewrite)
- `supabase/functions/get-shared-report/index.ts` (mirror grouping)
- `src/lib/asset-url.ts` / `src/hooks/useAssetUrl.ts` (dev warning + any shape fix confirmed by investigation)

No DB migration required for the tab fix. Any migration for assets will be proposed separately only if the investigation shows RLS is the cause.
