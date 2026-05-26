# Asset Access Policy — Finish Wiring + Production Readiness Sweep

## A. Audit findings (what's actually wired vs. what's missing)

**Already in place**
- `asset_access_policies` table + `get_asset_access_policy` RPC + `useAssetPolicy` cache hook.
- Admin Settings → "Asset access policies" card editing per-role flags.
- `WatermarkedImage` overlay driven by global `branding_settings`.
- `FilePreviewModal` accepts `allowDownload` and disables right-click/drag, hides download/copy/open buttons.
- `case-files` RLS helper now resolves access via `assets` / `case_requests` (last migration).

**Gaps blocking the feature from being honored**
1. **Policy bypassed in most viewers.** `PatientDetail.tsx` (line 1945), `PlanEditor`, and other call sites mount `<FilePreviewModal />` without `allowDownload`, so it defaults to `true`. Only `GlobalAssets` and the public viewers wire it.
2. **No per-asset ownership comparison.** `GlobalAssets` computes a single `downloadAllowed = isAdmin || policy.download_own || policy.download_others`. The policy distinguishes own vs others, but we never compare `asset.uploaded_by === user.id` to decide which flag applies — a user with `download_own=true, download_others=false` can still download everyone's files.
3. **`view_own` / `view_others` not enforced anywhere.** Asset lists rely entirely on RLS (patient scope). A user with `view_others=false` still sees other uploaders' files inside the same project.
4. **`force_watermark_on_download` is dead config.** `FilePreviewModal.downloadWithWatermark` only watermarks when `branding.watermark_text` is set; it never reads the policy flag. So toggling "Force watermark" in admin does nothing.
5. **Per-user overrides UI missing.** `AssetAccessPoliciesCard` comment says overrides "will be edited from Team Management in a follow-up" — never landed. Overrides can only be inserted by raw SQL today.
6. **Ownership column reliability.** `assets.uploaded_by` exists but legacy plan-section / case-attachment synthetic rows in `GlobalAssets` may not carry it; need a single resolver.

## B. Changes

### B1. Single source of truth for per-asset access
Add a small helper `src/lib/asset-access.ts`:
```ts
resolveAssetAccess(asset, currentUserId, policy, isAdmin) =>
  { canView, canDownload, mustWatermark }
```
Rules:
- Admin → `{true,true,false}`.
- Owner (`asset.uploaded_by === currentUserId`) → uses `view_own` / `download_own`.
- Non-owner → uses `view_others` / `download_others`.
- `mustWatermark = !isAdmin && (policy.force_watermark_on_download || !isOwner)`.

### B2. Wire every FilePreviewModal mount
- `PatientDetail`, `PlanEditor`, `CaseFilesPanel`, `Inventory`, any other `FilePreviewModal` mount: pass `allowDownload` from the resolver (against the currently-previewed file). Audit via `rg "FilePreviewModal"`.
- Extend `FilePreviewModal` to also accept `forceWatermarkDownload?: boolean` and use it inside `downloadWithWatermark` so watermark applies even when `branding.watermark_text` is empty (fallback to org name or "CONFIDENTIAL").

### B3. Per-asset gating in `GlobalAssets`
- Drop the global `downloadAllowed` flag. Compute per-row in the grid/list and when opening the preview.
- Filter the list: hide rows where `canView === false` (non-admin, non-owner, `view_others=false`).
- Visually mark "view-only" rows (small lock icon, no download button).

### B4. Enforce `force_watermark_on_download`
- `FilePreviewModal` reads the resolved `mustWatermark` and forces the canvas watermark path; if no watermark text is configured, fall back to `branding.org_name` then "CONFIDENTIAL — {date}".
- `WatermarkedImage` overlay continues to render whenever text exists; no change.

### B5. Per-user override editor
- Add an "Asset access" subsection to the user drawer in `TeamManagement.tsx`: same 5 toggles, with a "Use role default" reset. Writes to `asset_access_policies` with `scope='user', scope_id=user.id`. Calls `clearAssetPolicyCache()` on save.

### B6. Ownership column hygiene
- Confirm `assets.uploaded_by` is populated on every insert path (`patients.ts`, `treatment-plans.ts`, ai-capture, voice ingest, case-conversion). Add a backfill migration: `UPDATE assets SET uploaded_by = COALESCE(uploaded_by, (SELECT user_id FROM patients WHERE id = assets.case_id))` for null rows.
- For synthetic `section-*` / `case-*` rows in `GlobalAssets`, set `uploaded_by` from the source row (`plan_sections.created_by`, `case_requests.user_id`).

### B7. No DB / RLS changes
Storage RLS already grants read to anyone with patient scope (correct — view_own/view_others is a UX/product policy, not a security boundary). Documented in code comment so a future dev doesn't try to tighten storage RLS and break legitimate previews.

## C. Production-readiness sweep (focused, not boil-the-ocean)

Limit the audit to surfaces touched by this and the last two waves:

1. **Asset URL pipeline** — confirm `useResolvedAssetUrl` / `getAssetUrl` cache invalidation on re-upload; add a `?v=updated_at` cache buster on `asset.updated_at` change.
2. **Realtime** — ensure `assets` table is in the `supabase_realtime` publication so deletes/updates propagate to grids.
3. **Notification template coverage** — re-run `node scripts/lint-notification-coverage.mjs`.
4. **Surface mutation lint** — re-run `node scripts/lint-project-surfaces.mjs` after edits.
5. **Route audit** — quick sweep that every entry in `nav-catalogue.ts` resolves under `ProtectedRoute` for at least one non-admin role; record gaps in `docs/wiring-report.md`.
6. **Bundle hygiene** — verify `GlobalAssets` keeps virtualization/limit (already at 60 + load more).
7. **Demo data sanity** — confirm `[DEMO]` flag still cleans up via existing teardown.

Anything broader than this (full module-by-module audit, perf profiling, accessibility pass) needs its own scoped pass — I'll flag candidates in the wiring report rather than silently expanding scope.

## D. Out of scope
- New backend tables, new buckets, new edge functions.
- Changing storage RLS (already correct after last migration).
- Reworking branding/watermark visual style.
- A full RBAC re-audit beyond the asset surface.

## E. Verification
- Log in as `user` role with `view_others=false`: only sees own uploads in `/assets` and inside project detail. Project preview modal shows lock icon, no download button.
- Same user with `download_own=true`, `force_watermark=true`: own image downloads with a watermark stamped on the canvas even if global watermark text is empty.
- Admin: unchanged, full access.
- Re-upload an asset to same path: thumbnail refreshes without manual reload (cache buster).
- Lint scripts pass; wiring report updated.
