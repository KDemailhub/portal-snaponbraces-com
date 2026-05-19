# Plan — Plans, Presets, Shared Links, Companion Portal, Session Guard

Grouped by area. Each item ends with "Skip" or "Do" — risky/oversized items are deferred per your earlier guidance.

## 1. False "Session Expired" on /auth (SessionGuard)

**Root cause**: `SessionGuard` subscribes for *every* logged-in user and treats any other presence `join` on `session:<user.id>` as a kick. Re-mounts (HMR, tab refocus, route changes that unmount/remount the provider) generate a new `sessionId` and the *old* presence record briefly coexists → the new mount sees a "join" with a different key and kicks itself. It can also fire on /auth if a stale session is still cached.

**Do**:
- Debounce/grace-window: ignore presence joins for the first 1.5 s after `SUBSCRIBED`.
- Track only after we've reconciled current presence state; if our own key is already present (stale), `untrack` then re-`track`.
- Don't mount SessionGuard on public routes (`/auth`, `/journey/*`, `/phase/*`, `/plan/*`, `/book/*`, `/companion/*`, `/consent/*`, `/unsubscribe`).
- BroadcastChannel: ignore self-origin messages by also stamping `tabId` separate from `sessionId` and skipping when `document.visibilityState === 'hidden'` on the receiver.

## 2. Plan Preset → "Work Order" dropdown is blank

`PresetForms.tsx` seeds 11 `category: 'work_order'` rows (Standard Aligner, Retainer, …) but the picker filters `p.category === 'work_order'`. In production the catalogue is filtered by `applicable_modules` and most installs have these rows but with `category` blank or stored as `type='service'`. Result: empty dropdown.

**Decision (you asked: redundant or move to services/items?)**: Work-orders are *redundant* as a separate concept — they're already represented by `presets.type ∈ ('service','item')` with `applicable_modules` containing `production`/`design`. Consolidate.

**Do**:
- Treat "Work order" as a *view* over presets where `type IN ('service','item','treatment')` AND `applicable_modules @> ['production']`.
- Migration: backfill the 11 seeded rows to `type='service'`, `applicable_modules=['production','clinical']`, keep `category='work_order'` as a tag only.
- Update the two pickers (Plan-preset link & Request-type link) to query `listPresets({ module:'production' })`.
- Rename label to "Linked service / work item" in UI.

## 3. Plan Preset — Dental-chart-only section (no CSV)

You want a section type that renders the same tooth picker used in clinical/case-request (select teeth + per-tooth note).

**Do**:
- Add new `section_type: 'tooth_chart'` (data_json: `{ notation:'fdi'|'palmer', selections: [{tooth, notes}] }`).
- Render with existing `PalmerToothPicker` (already in codebase) in PlanEditor + PresetForms field builder + public share view.
- CSV "dental_chart" stays as advanced/table variant.

## 4. Media thumbnails everywhere they're missing

- **Case Request → attach media step**: render a grid of thumbnails (image/pdf 1st-page) with per-item tag input. Currently shows filenames only.
- **PlanEditor → upload media**: show a preview thumbnail next to label/tag inputs before save (library tab already does this — extract the same `<MediaThumb>` component).
- **Project Assets section of a plan**: allow inline tag editing (chip input with autocomplete from existing tag presets).

## 5. Service-level attachments in Case Request

Currently the per-service "attach" button is dead; only the bottom one works. **Do**: wire per-service attachments to `case_service_attachments` (or `data_json.services[i].attachments[]`) so files are tagged with `service_id`. Public/staff views show them grouped under each service.

## 6. Shared links: watermark + non-downloadable

Applies to `/journey/:id`, `/phase/:id`, `/plan/:id` when unauthenticated.

**Do**:
- New `src/lib/watermark.ts`: canvas overlay with diagonal repeating text "snaponbraces | inKD" (configurable). Returns a Blob for downloads and a wrapped `<WatermarkedImage>` component for display (SVG overlay, `pointer-events:none`, `user-select:none`, right-click disabled).
- `<WatermarkedImage>` replaces `<img>` in all public plan/phase/journey renderers.
- Block download: remove all `download` attrs, intercept right-click / drag-start, serve via short-TTL signed URLs (already in place); for "Download" CTAs on public view, route through a server-side endpoint that bakes the watermark into the file (canvas → blob) then triggers download — so downloaded copies also carry watermark.
- PDFs: stamp via pdf-lib in `get-shared-report`/plan export edge.
- Videos: CSS overlay only (no transcoding) — disable `controlsList="nodownload"` + `disablePictureInPicture`.

## 7. Watermark management in Settings

New Settings → Branding tab:
- Watermark text (default "snaponbraces | inKD")
- Opacity, angle, density
- Optional logo image
- Toggle per share-type (plan / phase / journey / companion)
- Stored on `app_settings` (single row) or `organization_settings`.

## 8. Plan notes — WYSIWYG + Tables

**WYSIWYG**: replace `<Textarea>` in note sections with **TipTap** (`@tiptap/react` + StarterKit + Underline + TextStyle + Color extensions). Toolbar: B I U, bullets, numbered, color picker.

**Tables**:
- New section type `table` with editable headers, add/remove row & column.
- TipTap `Table` extension reused both in note sections (inline tables) AND as standalone section.
- Public share renders `<div className="overflow-auto"><table>…</table></div>` so scrolls appear when overflowing.
- Preset additions: support `table` presets (predefined header set + starter rows) under PresetForms new tab "Tables".

## 9. Companion link → mini patient portal

`ShareSettingsDialog` per-section toggles on `patients`:
- `companion_enable_messaging` (default on)
- `companion_enable_photo_upload` (default on)
- `companion_enable_aligner_tracking` (default = auto: on when active aligner_treatment exists)
- `companion_enable_appointments` (request/book — default on)
- `companion_enable_records` (default off; staff must explicitly share records)

**Aligner-linked progress photos**:
- When toggle on AND patient has active aligner treatment, companion upload form adds "Tag to aligner #N (arch)" selector.
- New table `aligner_progress_photos(id, treatment_id, aligner_number, asset_id, patient_id, note, captured_at, source)`.
- `submit_patient_portal_action` extended: for `progress_photo` with `treatment_id`, insert row + tag asset `aligner-progress`, `treatment:<id>`, `aligner:<n>`.
- `PatientAlignersTab` gains a "Progress photos" strip per treatment with realtime sync; assets still listed in Assets as before.

**Staff-shared records**:
- New table `patient_companion_records(id, patient_id, kind ∈ ('asset','plan','phase','journey','report'), ref_id, label, shared_by, shared_at, revoked_at)`.
- "Share to companion" action on Assets row, Plan/Phase/Journey share dialog, PatientDetail.
- Companion view shows "Records" section gated by `companion_enable_records`; open in read-only watermarked view (reuses §6).

**Messaging / booking already exist** — just gate them behind toggles and surface in companion UI.

## 10. /journey/d35422ba-… one plan shows images, other doesn't

Likely root causes (will confirm by inspecting that journey + reading `JourneyView` + `media-utils.ts`):
- Plan A uses `data_json.storage_path` (signs correctly), Plan B has only legacy `file_url` pointing to old bucket path → `getAssetUrl` returns `null` for unauthenticated viewers because `case-files` bucket is private and public route can't sign.

**Do**:
- Public share endpoint (`get-shared-report` or new `resolve-plan-media`) signs URLs server-side using service role, returns ready-to-render URLs.
- Backfill migration: for any `plan_sections` row with image/video/audio and no `data_json.storage_path`, derive it from `file_url` via `extractCaseFilesPath` (one-time).
- Audit script `scripts/audit-plan-media.mjs` to log unresolved rows.

## 11. Dead-code / consolidation found

- Drop the `work_order` `category` literal once §2 lands (keep tag only).
- `useOptimisticMutation.ts` (already removed in prior pass).
- `linked_work_order_id` field renamed to `linked_service_preset_id`; migration alias for back-compat.

## Out of scope (deferred — too invasive vs. risk)

- Replacing the existing TipTap-incompatible custom markdown renderer in legacy reports.
- Video watermark burn-in (would require ffmpeg edge function).
- Rebuilding companion auth (still token-based).

## Technical / file map

```
NEW
  src/lib/watermark.ts
  src/components/shared/WatermarkedImage.tsx
  src/components/plan/RichTextEditor.tsx           (TipTap)
  src/components/plan/PlanTableSection.tsx
  src/components/clinical/ToothChartSection.tsx
  src/components/companion/CompanionRecordsPanel.tsx
  src/hooks/useCompanionRecords.ts
  src/hooks/useCompanionAlignerUpload.ts
  src/pages/SettingsBranding.tsx
  scripts/audit-plan-media.mjs
  supabase/functions/resolve-shared-media/index.ts

MODIFY
  src/components/SessionGuard.tsx                  (debounce, public-route bypass)
  src/App.tsx                                      (mount SessionGuard only inside auth-gated layout)
  src/pages/PresetForms.tsx                        (work-order → service view, tables tab)
  src/pages/PlanEditor.tsx                         (TipTap notes, table, tooth_chart, media thumbs, asset tag editing)
  src/pages/CaseSubmission.tsx                     (per-service attachments, media thumbnails)
  src/pages/PatientPortalPublic.tsx                (companion toggles, records, aligner upload)
  src/pages/JourneyView.tsx / PlanShare / PhaseShare  (WatermarkedImage, no-download, signed media)
  src/components/ShareSettingsDialog.tsx           (companion toggles)
  src/components/aligner/PatientAlignersTab.tsx    (progress photo strip)
  src/lib/media-utils.ts                           (server-signing path)
  supabase/migrations/...                          (new tables, columns, RPC extensions, watermark settings)

DB
  + patients.companion_enable_* columns
  + aligner_progress_photos
  + patient_companion_records
  + app_settings.watermark_* (or organization_settings)
  + presets backfill for work_order rows
  + plan_sections backfill storage_path
  + extend submit_patient_portal_action RPC
  + RLS for all new tables
```

## Verification

- `tsc --noEmit` clean.
- Manual: open `/auth` in 2nd tab → first tab no longer kicked.
- Plan preset "Work order" dropdown shows 11 items.
- Public journey link: images render via signed URLs, watermark visible, right-click blocked, download produces watermarked file.
- Companion link: toggle aligner tracking; upload photo → appears in Assets *and* Aligner tab progress strip.
- Plan note: bold/italic/color/list/table; published view renders same with horizontal scroll on overflow.
