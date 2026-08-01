# Fix Tools Library save + make embedded apps run full screen

## What is actually wrong (verified on the live backend)

- The error "permission denied for function user_has_any_role" is a missing grant, not a form bug. The read rule on the tools table calls three helper functions; `has_role` and `can_use_tool` are callable by signed-in users, but `user_has_any_role` is callable only by internal roles. Saving a tool reads the row back immediately, so every save fails at that step — which is why the table is still empty.
- `can_use_tool` itself is correct (it uses slug/category) — my earlier note about wrong column names was mistaken.
- The uploaded Ceph Suite is a single self-contained HTML app with inline scripts plus a Google Fonts stylesheet link. The current viewer injects a strict content policy that blocks remote fonts/styles, so the app would load but lose its typography.
- The viewer renders apps in a fixed 80%-height box inside the normal page layout, so a dense tool like this has no room to work.

## Fix plan

1. **Grant access to the helper function** so signed-in users can be evaluated against role-scoped tools. This unblocks saving and listing tools for admins and everyone else.
2. **Re-check the tools read rule end to end** after the grant: admin sees all, "everyone signed in" tools visible to any user, role- and user-scoped tools visible only to their audience.
3. **Full-screen tool experience** in the tool viewer:
   - Apps open in an immersive layer that fills the whole window (and requests real browser full screen where available), with the app iframe at 100% width/height.
   - A thin translucent top frame overlays the app: tool title on the left, "Open in new tab" (documents/images) and a clear X on the right. Clicking X (or pressing Escape) exits back to the library.
   - The frame auto-dims to a slim bar so it does not steal space from the app.
   - Documents and images keep the in-page reading view and gain the same "expand to full screen" control.
4. **Let self-contained apps actually run**: keep the sandbox (no same-origin access, no network calls back to the app data) but allow remote stylesheets, fonts and images so apps look like the original. Inline scripts stay allowed; external scripts, iframes and embeds stay stripped.
5. **Wiring pass on the tools module**: library card → viewer route by slug, category access grants, per-user view tracking, audit entries, and the signed-URL function all exercised once with a real upload.
6. **Verification**: upload the attached Ceph Suite HTML through the real UI as admin, confirm the row saves, open it, confirm it renders full screen with working tabs/controls and exits cleanly; repeat with one PDF and one image.

## Technical notes

- Migration: `GRANT EXECUTE ON FUNCTION public.user_has_any_role(uuid, text[]) TO authenticated, anon;` (function is already security-definer and search-path pinned).
- `src/pages/ToolViewer.tsx`: add an immersive container (fixed inset-0, high z-index), Fullscreen API with graceful fallback, Escape/X exit, and relax the injected policy to `style-src`/`font-src`/`img-src` https + data/blob while keeping `connect-src 'none'`.
- No changes to the upload form beyond what already landed.
