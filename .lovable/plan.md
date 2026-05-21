## Where the watermark & download settings live today

These are **global, project-wide** settings — not per-link.

- **Location:** `Settings` page → admin-only card **"Branding & watermark"** (`src/components/admin/BrandingCard.tsx`, mounted at `src/pages/Settings.tsx:451`). Visible only to admins.
- **What's there:** logo, watermark text, position, opacity, and the **Allow companion download** toggle.
- **Storage:** single row in `branding_settings` (`scope='global'`).
- **Applied on:** `/p/<token>` (PatientPortalPublic), `/journey/<token>`, `/phase/<token>` (JourneyView), `/report/<token>` (ReportView), and lightbox preview — all already wired to `WatermarkedImage` + `FilePreviewModal` honoring `allow_companion_download`.
- **Not in the Companion link dialog** you screenshotted — that dialog (`ShareSettingsDialog`) is only **per-link** (PIN, expiry, section toggles, self-book). That's why you couldn't find the watermark toggle there.

## Why you couldn't confirm it works

1. The control is in `Settings` (admin-only), not on the companion popover.
2. If `watermark_text` is blank in `branding_settings`, the canvas runs but draws nothing → looks like "watermark is broken" when it's just empty.
3. `allow_companion_download = true` (default seed) → right-click & download buttons all show, again looking like nothing is enforced.
4. The branding cache is module-scoped — after toggling Settings you have to either let `branding:changed` fire or hard-reload the share tab.

## Plan

### 1. Make the feature discoverable from the Companion link dialog (read-only pointer)
- `src/components/ShareSettingsDialog.tsx`: add a small "**Branding & downloads**" info row at the bottom that shows current effective values fetched from `branding_settings`:
  - "Watermark: *SnapOn Braces* (bottom-right, 25%)" or "**No watermark set**"
  - "Downloads: **Blocked**" or "**Allowed**"
  - Button "Edit in Settings → Branding" → links admins to `/settings#branding`, hidden for non-admins with a tooltip "Ask an admin".
- `src/pages/Settings.tsx`: add `id="branding"` to the wrapper around `<BrandingCard />` so the anchor scrolls into view.

### 2. Verify the existing wiring end-to-end and fix the gotchas
- Confirm `JourneyView`, `ReportView`, `PatientPortalPublic` all consume `payload.branding` from `get-shared-report` and prime the cache via `primeBrandingCache` (already shipped — re-check after this plan lands).
- `WatermarkedImage`: if `watermark_text` is empty and `logo_url` is null, skip the canvas bake entirely (cheaper + clearer — currently it still runs `toBlob` on every image). Keep download-suppression overlay independent.
- `BrandingCard` save → already dispatches `branding:changed`. Also call `primeBrandingCache(next)` directly with the saved row so the admin's own preview tab updates without waiting on the event listener race.
- `FilePreviewModal`: confirm the `allowDownload=false` branch also blocks the `Cmd/Ctrl+S` keyboard shortcut via `onKeyDown` on the dialog (currently only context-menu/drag are blocked).

### 3. Production-readiness sweep (no functional change unless a bug is found)
- Run `code--dependency_scan` and address high/critical only.
- Run `supabase--linter` and fix any new RLS/security warnings on tables touched in recent waves (`branding_settings`, `case_service_attachments`, `patient_companion_records`, `patient_share_tokens`).
- Edge functions sanity: confirm `get-shared-report`, `get-signed-asset`, `handle-email-unsubscribe`, `send-transactional-email`, `process-email-queue` all build and have correct `verify_jwt` in `supabase/config.toml`.
- Lint scripts: run `node scripts/lint-notification-coverage.mjs` and `node scripts/lint-project-surfaces.mjs`; fix anything they flag.
- `WatermarkedImage` `useEffect` deps: `onBakedUrl` is a fresh function on every parent render → causes re-bake loops on `JourneyView`. Wrap callers in `useCallback` or drop it from the deps array intentionally with a comment.
- Remove duplicate `loadBranding` export at the bottom of `WatermarkedImage.tsx` (already exported via `primeBrandingCache` / `invalidateBrandingCache`; the bottom `export { loadBranding }` is now dead and confusing).
- `src/lib/share-utils.ts`: the `SHARE_BASE_URL` constant is hard-coded to `portal.snaponbraces.in`. After your workspace transfer the new owner will rebrand — extract to a single `VITE_PUBLIC_SHARE_BASE_URL` env with the current value as fallback, so the next workspace only edits `.env` instead of grep-replacing.

### 4. Email infra handoff note (no code change, doc only)
- Add a `docs/handoff.md` checklist: rotate Lovable Cloud / Supabase keys, change `branding_settings.watermark_text`, replace `SHARE_BASE_URL` env, re-verify Resend domain `notify.portal.snaponbraces.in` (or its replacement) and SPF/DKIM, re-run `e2e-lifecycle-harness`.

### Out of scope
- Per-link override of watermark/download (would need a column on `patient_share_tokens` — flag for a future wave).
- Watermarking video frames (requires re-encoding; documented as a known limitation).

### Files touched
- `src/components/ShareSettingsDialog.tsx` (add branding info row + admin link)
- `src/pages/Settings.tsx` (anchor id)
- `src/components/WatermarkedImage.tsx` (skip-bake-when-empty, remove dead export, fix deps)
- `src/components/admin/BrandingCard.tsx` (prime cache on save)
- `src/components/FilePreviewModal.tsx` (block save shortcut when downloads disabled)
- `src/lib/share-utils.ts` (env-driven base URL)
- `docs/handoff.md` (new)

Approve to proceed; I'll start with the ShareSettingsDialog pointer so you can immediately see/verify the active branding state from the same place you mint the link, then work through the sweep.