## Scope

Ship the remaining Wave 2 items from the running plan as a single, carefully sequenced delivery. Every step lands with DB → server → client wiring so nothing is half-wired.

---

## Sequence

### 1. Storage-path backfill + resolver hardening (finishes journey-link fix)

- Migration: for every `plan_sections` row where `section_type IN ('image','video','audio')` and `data_json->>'storage_path'` is null, derive it from `file_url` via `extractCaseFilesPath` logic in SQL (regex on `/object/(public|sign)/case-files/(.+)`) and from `assets.related_id = 'media:'||media_key` as a second pass.
- `get-shared-report`: already extended in Wave 1 — add the same `assetByMediaKey` fallback to the authenticated `JourneyView`/`PlanEditor` read paths via `resolveMediaUrl` (client-side `media-utils.ts`) so internal viewers benefit too.

### 2. Per-service attachments in Case Submission + thumbnails

- Migration: `case_service_attachments (id, case_id, service_id, file_url, storage_path, file_name, mime, uploaded_by, created_at)` with RLS mirroring `cases`.
- `CaseSubmission.tsx`: per-row upload control + thumbnail grid; persist on save.
- Case-request list + Plan upload list + Plan asset list: show 64×64 thumbs (signed via `getAssetUrl`) and inline tag-editing popover on the asset list (writes `assets.tags`).

### 3. Watermarking + Branding settings

- Migration: `branding_settings (id, scope='global', logo_url, watermark_text, watermark_opacity, watermark_position, allow_companion_download)` single-row, admin-only RW.
- Component `WatermarkedImage`: canvas-composites the watermark on top of the signed URL; exposes `bakedBlobUrl` for download.
- `oncontextmenu` + `user-select:none` + drag-disable for no-download mode.
- `Settings → Branding` page (admin only): edit watermark text/logo/opacity/position + companion download toggle; uploads logo to a new public `branding` bucket.
- Companion share viewers (`PatientPortalPublic`, `JourneyView` public mode, `ReportView`) swap `<img>` for `<WatermarkedImage>` whenever `share_token` context is set.

### 4. Companion mini-portal (per-section toggles + new tables)

- Migration:
  - `patients.companion_sections jsonb default '{"messaging":true,"photos":true,"aligner":true,"appointments":true,"records":false}'`
  - `aligner_progress_photos (id, treatment_id, patient_id, stage_no, arch, file_url, storage_path, uploaded_by, source enum('staff','companion'), created_at)` + RLS (`can_access_patient` + companion via share token).
  - `patient_companion_records (id, patient_id, title, description, file_url, storage_path, shared_by, shared_at)` + RLS.
  - Realtime: add both tables to `supabase_realtime` publication.
- `ShareSettingsDialog`: section-toggle grid bound to `companion_sections`.
- `PatientPortalPublic`: tabbed UI gated by toggles; aligner tab shows stage timeline with companion-uploaded photos tagged.
- Staff "Share to companion" button in `PatientAlignersTab` photo grid and `GlobalAssets` row → inserts into `patient_companion_records`.
- Companion uploads land in `case-files` under `companion/<patient_id>/...` and into `aligner_progress_photos` tagged `source='companion'`.

### 5. Tooth-chart-only plan section

- Extend `plan_sections.section_type` allowlist to include `'tooth_chart'`.
- `PlanEditor`: new section type option; renders `PalmerToothPicker` with read/write toggle; persists selection in `data_json.teeth` (array of FDI numbers).
- Share view (`get-shared-report` + `JourneyView` viewer): read-only render of the picker.

### 6. Rename `linked_work_order_id` → `linked_service_preset_id`

- Migration: `ALTER TABLE … RENAME COLUMN`, plus a view/trigger alias for back-compat so old payloads still write (`linked_work_order_id` becomes a generated alias or BEFORE INSERT trigger that copies to the new column).
- Update every reference in `src/**` and `supabase/functions/**` to the new name.
- Regenerate types (auto).

---

## Technical details

- **Watermark compositing**: load image into `<canvas>`, draw image, then draw text/logo at requested corner with `globalAlpha = opacity`. Cache resulting `blob:` URL per session; revoke on unmount.
- **No-download**: `pointer-events:none` on a transparent overlay div + `contextmenu` handler returning false; download button uses the baked blob explicitly. Honest UX — users can still screenshot.
- **RLS for new tables**: reuse existing `can_access_patient(patient_id)` for authenticated reads; share-token reads stay through `get-shared-report` (service role) — no direct anon read policies.
- **Back-compat alias** for column rename: use a `BEFORE INSERT OR UPDATE` trigger that copies whichever column the client sent into the canonical one, plus a generated column for reads. Drop after one deploy cycle.
- **Order of execution**: migrations land first (each step gates its UI), then edge functions redeploy, then client code. After step 1's migration I will paste the verification query into a note before continuing.

---

## Status (this delivery)

- ✅ Step 1: storage-path backfill migration + resolver fallbacks shipped.
- ✅ Step 3: branding table + `WatermarkedImage` + Settings → Branding card; companion viewer now uses it.
- ✅ Step 4: companion mini-portal — `companion_sections` + `aligner_progress_photos` + `patient_companion_records` tables, RLS, realtime; `ShareSettingsDialog` toggles; **`get_patient_portal` extended** to return sections, branding, records, aligner photos; `PatientPortalPublic` gates each section by the toggle, swaps `<img>` for `<WatermarkedImage>`, and renders a Records card; **GlobalAssets** has a "Share to companion" button that inserts `patient_companion_records`.
- ✅ Step 6: `linked_work_order_id` → `linked_service_preset_id` rename (TS-only — column does not exist in DB; back-compat alias preserved).
- ⏳ Step 2: per-service attachments in Case Submission — schema + UI deferred (large, isolated).
- ⏳ Step 5: tooth-chart-only plan section — deferred (PlanEditor refactor is invasive; needs its own pass).
- ⏳ Companion-side upload tagged as `source='companion'` into `aligner_progress_photos` — deferred.
- ⏳ "Share to companion" in `PatientAlignersTab` — deferred (GlobalAssets covers the global path).

## Out of scope

- Tooth-chart drawing on existing image sections (separate feature).
- Mobile companion PWA install prompt (already exists).
- Email/SMS notification of new companion shares (Wave 3).
