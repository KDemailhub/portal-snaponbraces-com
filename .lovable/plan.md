## Current state — watermark & download on share links

| Surface | Watermark | Download blocked when `allow_companion_download=false` |
|---|---|---|
| `/p/<token>` (PatientPortalPublic — companion) | ✅ `WatermarkedImage` on aligner + progress photos | ✅ context-menu/drag suppressed, download buttons hidden |
| `/journey/<token>` and `/phase/<token>` (JourneyView) | ❌ raw `<img src=…>` — no watermark | ❌ right-click save works, no policy applied |
| `/report/<token>` (ReportView) | ❌ raw `<img>` in Illustrations card | ❌ same |
| Lightbox preview (both viewers) | ❌ raw image | ❌ |
| Video/audio sections | n/a | partial — `controlsList="nodownload"` only |

`branding_settings` is anon-readable (`USING true`), so `WatermarkedImage` already works in unauthenticated viewers. The only reason journey/plan share links don't enforce branding today is that those two pages were never switched over to `WatermarkedImage`.

`get-shared-report` does not currently return a `branding` block; the viewers can fetch it client-side via the existing public SELECT policy, so no edge-function change is strictly required (but bundling it saves a round trip).

---

## Plan

### 1. Wire watermark + download policy into journey & report viewers
- `src/pages/JourneyView.tsx`
  - Add `const [allowDownload, setAllowDownload] = useState(true)` and load `branding_settings.allow_companion_download` once on mount (same pattern as `PatientPortalPublic`).
  - Replace the `<img>` in the `images` tab and any lightbox image with `<WatermarkedImage src=… allowDownload={allowDownload} />`.
  - On the lightbox / preview dialog, hide the "Download" button when `!allowDownload`; when enabled, serve the watermarked blob from `onBakedUrl`.
  - Keep `controlsList="nodownload"` on `<video>`/`<audio>` and additionally suppress the download control element when `!allowDownload`.
- `src/pages/ReportView.tsx`
  - Same treatment for the Illustrations card and its lightbox.

### 2. Bundle branding in the share payload (perf + single source of truth)
- `supabase/functions/get-shared-report/index.ts`
  - After resolving the share, `SELECT logo_url, watermark_text, watermark_opacity, watermark_position, allow_companion_download FROM branding_settings WHERE scope='global'` and include it as `payload.branding`.
  - Viewers prefer `payload.branding` and fall back to the in-component fetcher only if absent (back-compat with cached payloads).

### 3. Cosmetic header branding on share viewers
- When `branding.logo_url` is set, render it in the JourneyView and ReportView header (replacing/augmenting the existing wordmark). Already done on PatientPortalPublic — extract a tiny `<ShareHeaderBrand />` and reuse.

### 4. Gap sweep — confirmed already wired (no action)
- PIN-protected portal RPC hot-fix (`get_patient_portal`) — shipped in `20260520112026_*.sql`.
- `case_service_attachments` table + per-row uploader in `CaseItemEditor` — shipped.
- Tooth-chart section type in `PlanEditor` + `JourneyView` read-only render — shipped.
- `PatientAlignersTab` Share2 button → `patient_companion_records` insert — shipped.
- Realtime subscriptions on `PatientPortalPublic` for aligner photos, companion records, plans, plan_sections — shipped.
- Email infra for `notify.portal.snaponbraces.in` — verified.

### 5. Minor polish surfaced during the sweep
- `WatermarkedImage` `loadBranding` cache is module-scoped — fine for one share session, but invalidate it on the admin `BrandingCard` save so previews update without a hard reload: emit a `window.dispatchEvent(new Event('branding:changed'))` after save and have `WatermarkedImage` clear `cached` on that event.
- Plan/journey lightbox: stop using the raw `file_url` for the download anchor; route through `getAssetUrl` so a fresh signed URL is minted.
- Add a tiny `data-watermarked` attribute on the rendered `<img>` so QA can verify visually.

### Out of scope
- True DRM (impossible in a browser; documented as friction + provenance only).
- Per-link override of branding/download (would need a column on `patient_share_tokens`).
- Watermarking videos (canvas baking would require re-encoding).

### Files touched
- `src/pages/JourneyView.tsx`
- `src/pages/ReportView.tsx`
- `src/components/WatermarkedImage.tsx` (cache invalidation)
- `src/components/admin/BrandingCard.tsx` (dispatch event on save)
- `supabase/functions/get-shared-report/index.ts` (bundle branding)

Approve to proceed; I'll start with the edge-function payload change so the viewers can read branding from a single source, then convert JourneyView, then ReportView.