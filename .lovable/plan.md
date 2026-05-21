## What I found

### 1. Watermarks not visible on `/journey`, `/phase`, `/report` links — root cause identified

The wiring is correct end-to-end (edge function bundles `branding`, viewers prime the cache, `WatermarkedImage` is used for plan illustrations). The reason **no watermark renders** is in `WatermarkedImage.tsx`:

- It loads the image with `img.crossOrigin = 'anonymous'` and bakes the watermark on a `<canvas>`.
- Supabase Storage signed URLs **do not return the `Access-Control-Allow-Origin` header** unless the bucket's CORS config explicitly allows it. When CORS is missing, `canvas.toBlob()` throws `SecurityError: tainted canvas` → the catch block silently sets `failed=true` and shows the **raw, un-watermarked image**.
- Even when CORS happens to work, the saved `watermark_opacity = 1` in DB renders as fully opaque white text — often hard to see on bright dental photos.

Current DB state (verified):
```
scope=global  watermark_text="SnapOn Braces"  opacity=1  position=center  allow_companion_download=true
```

So: download buttons are visible because the admin has it set to `true`. That is **the setting working as configured**, not a bug — but it's not obvious from the UI.

### 2. Other production-readiness issues found in this sweep

- **`get_my_inbox` RPC is broken** (returns HTTP 400 on every Inbox page load — visible in network log: `column t.assignee_id does not exist`). The function body also references non-existent columns on `agent_alerts` (`aa.title`, `aa.description`, `aa.resolved_at`, `aa.action_url`, `aa.assigned_to`) — actual columns are `summary`, `status`, `assignee_user_id`. **Inbox is silently empty for everyone right now.**
- `WatermarkedImage` re-fires `setBakedUrl(null)` on every src change, briefly showing a grey placeholder before the bake completes — feels broken on fast scroll.
- No visible confirmation in Settings → Branding that a save took effect on already-open share viewers (the `branding:changed` event works only within the same tab/origin, share viewers are usually different windows).

## Plan

### A. Make watermarks actually render (switch from canvas-bake to CSS overlay)

Rewrite `WatermarkedImage.tsx` to **overlay** the watermark on top of the raw `<img>` instead of baking it into a canvas. This removes the CORS dependency entirely and makes the watermark always visible.

- Render the source image directly (no `crossOrigin`, no canvas, no blob URL).
- Layer an absolutely-positioned `<div>` over the image with the watermark text, using:
  - `pointer-events: none`
  - position-aware flex/absolute placement (top-left, center, bottom-right, tiled via CSS repeating background)
  - opacity from branding (clamped 0.1–0.9 so opacity=1 still reads visibly with text-shadow)
  - text-shadow for legibility on any background
- Keep `allowDownload=false` protections: `onContextMenu` block, `onDragStart` block, `user-select: none`, transparent overlay on top.
- Drop the `onBakedUrl` callback (no longer needed) — update callers.
- Result: works for all signed/public Supabase URLs regardless of bucket CORS, and watermark is always visible.

### B. Surface the download/watermark policy clearly

In `BrandingCard.tsx`:
- Show a live preview tile (sample image + current watermark overlay) so the admin sees exactly what viewers see, immediately after Save.
- Add a one-line caption next to "Allow downloads" explaining: *"When off, the Download button and right-click save are disabled on all share links."*

In `ShareSettingsDialog.tsx` (already shows the read-only branding row): add a small "Preview" link that opens the share URL in a new tab so the admin can verify before sending.

### C. Fix the broken `get_my_inbox` RPC (separate migration)

Rewrite the function to use the real column names:
- `tasks.assigned_to` (not `assignee_id`)
- `agent_alerts.summary` as title, `agent_alerts.status='open'` as the open filter (not `resolved_at`), `assignee_user_id` (not `assigned_to`), drop `aa.description` / `aa.action_url` references.
- Re-test with the existing Inbox page.

### D. Production-readiness sweep

1. Run `supabase--linter` and address any new errors/warnings introduced since last sweep.
2. Run `scripts/lint-notification-coverage.mjs` and `scripts/lint-project-surfaces.mjs`; fix any newly-flagged gaps.
3. `code--dependency_scan` — patch any high/critical CVEs.
4. Grep for other RPCs referenced from the client and spot-check they exist with the called signature (catches more "silent 400" bugs like `get_my_inbox`).
5. Verify share-link flows end-to-end in the browser:
   - Open `/journey/<token>` → watermark visible, download button hidden when `allow_companion_download=false`.
   - Open `/report/<token>` → same.
   - Open `/p/<token>` (companion) → same.
   - Toggle Branding → reload share link → change reflected.
6. Update `docs/handoff.md` with the final checklist for workspace transfer + email rotation.

### Technical notes

- The CSS-overlay watermark approach is the standard solution; canvas baking is only needed when you want the watermark embedded in a downloaded file. Since downloads are gated separately and the goal is on-screen attribution + screenshot friction, overlay is strictly better here.
- `primeBrandingCache` and the `branding:changed` event listener stay (still useful for admin's own preview tab).
- No schema changes required for (A) and (B). Only (C) needs a migration to replace `get_my_inbox`.

### Out of scope

- Per-link watermark/download overrides (still global only).
- Watermarking video frames (still images only).
- Reworking the canvas baker for future "download with watermark embedded" feature.
