## Goal
The Global Assets page and surrounding navigation feel slow, and clicking a media tile often shows nothing. Fix both issues in a focused pass, plus light responsive/reliability polish — without touching unrelated modules.

## Diagnosis

### Why /assets is slow
`src/pages/GlobalAssets.tsx` `fetchAssets()` runs **7 sequential round-trips** on every mount (`assets` → `patients` → `plan_sections` → `treatment_plans` → `phases` → `patients` again → `case_requests`) with no cache, no row limits, no parallelism. Each navigation back to the page repeats the whole chain. Tag aggregation and patient-scope filtering happen client-side on the full result set.

### Why media doesn't display when clicked
1. The `case-files` bucket is **private** (RLS via `can_access_storage_path`). Every preview must mint a fresh signed URL through `useAssetUrl` → `supabase.storage.createSignedUrl`.
2. `FilePreviewModal` renders `<img>/<video>/<iframe>` against `displayUrl = signedUrl || file?.url`. When signing fails (path not accessible to the current user, or the row stores a legacy bare URL), it silently falls back to the original `public/case-files/...` URL — which is **403** on a private bucket → blank image, blank video.
3. There's no loading state and no error fallback shown to the user, so it just looks broken.
4. A few `assets` rows have mismatched `file_type` (audio file saved as `video/webm`), which routes them to the wrong player.

### Why the rest of the app feels heavy
The sidebar, recents strip, and command palette all mount on first paint. Most pages are not lazy-route-split, so the initial bundle is large. (We won't refactor the whole app — only the surface the user is on.)

## Changes

### 1. Global Assets — speed
- Convert `fetchAssets` to **react-query** (`useQuery`, key `['global-assets', userId, isAdmin]`, `staleTime: 60_000`, `gcTime: 5min`). Navigating away and back returns instantly from cache.
- **Parallelize** the three top-level fetches (`assets`, `plan_sections`, `case_requests`) with `Promise.all`. Inside each branch, collapse the patient/plan/phase lookups into one `Promise.all` batch.
- Cap each source at a reasonable ceiling (`assets` 500, `plan_sections` 300, `case_requests` 300) ordered by `created_at desc`, with a "Show older" affordance. Today's 24-file workspace stays instant; larger workspaces stop blocking.
- Pre-resolve the **first 24 signed thumbnail URLs** in a single batched `Promise.all` after fetch, so the visible grid paints with real signed URLs instead of one round-trip per tile.
- Memoize `allTags` derivation; move scoped filtering inside the query function so the render path is pure.

### 2. Media display — reliability
- In `FilePreviewModal`:
  - Show a spinner while `signedUrl` is resolving.
  - If `useAssetUrl` returns `null` (sign failed / no access), show a clear error state ("This file is no longer accessible — it may have been removed or you may not have access") with an "Open original" fallback button.
  - Never silently fall back to the unsigned `public/...` URL on a private bucket — that's what produces the blank view.
- In `useAssetUrl` / `getAssetUrl`: when sign fails, log the path once (dev only) and return `null` (already does) — keep behavior, just make the consumer surface it.
- Auto-correct obvious `file_type` mismatches at render time: if `file_type` starts with `video/` but the filename starts with `audio_` or ends in `.mp3/.m4a/.wav/.ogg`, treat as audio (and vice-versa). One small helper in `FilePreviewModal`.
- For the grid thumbnail, render a **video poster frame** for `video/*` (use `<video preload="metadata" muted>` with the signed URL and `#t=0.1` fragment) instead of the generic film icon — so users see what the file actually is before clicking.

### 3. Responsive + reliability polish (scoped)
- Make the `/assets` toolbar wrap cleanly on narrow widths (filters stack instead of overflowing).
- Add `loading="lazy"` and explicit `width/height` on grid `<img>` to remove CLS and cut initial decode cost.
- Add a single error-boundary around `<FilePreviewModal>` so a broken media item never blanks the page.

## Out of scope (call out)
- No schema changes, no migrations, no RLS edits.
- No global app-wide bundle restructure. If after this pass the rest of the app still feels heavy, we'll do a separate route-splitting pass.
- No changes to Sidebar/role-permissions wiring (already done in earlier turns).

## Files touched
- `src/pages/GlobalAssets.tsx` — react-query rewrite of `fetchAssets`, parallel batching, row caps, prefetch signed URLs, responsive toolbar, lazy `<img>`.
- `src/components/FilePreviewModal.tsx` — loading/error states, no fallback to unsigned URL, audio/video type auto-correct.
- `src/hooks/useAssetUrl.ts` — return a `{ url, loading, error }` shape (or expose a second hook) so the modal can render states. Keep the old default export signature for other callers via a thin wrapper.
- `src/components/SignedImage.tsx` — add `loading="lazy"` default + skeleton while resolving.

## Validation
- Open `/assets`, confirm first paint < 1s on warm cache, thumbnails appear without per-tile flicker.
- Click an image → loads. Click a video → plays. Click a file where access is denied → see the clear error state instead of a blank modal.
- Navigate away and back → instant from react-query cache.
- Resize to 375px → toolbar wraps, grid collapses to 1 column cleanly.
