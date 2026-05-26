## Goal

You're reporting four concrete symptoms that all point at the same underlying issue: **role gating is split across three layers (route guards in `App.tsx`, sidebar visibility in `Sidebar.tsx`, and the `MATRIX` in `role-modules.ts`) and they disagree.** Lab users get routes the matrix says they shouldn't have, assets refuse to render because the URL path is wrong, and admin-only toggles (Command Center flag) have no UI.

This plan fixes the symptoms and re-aligns the three layers so future role/permission work touches **one source of truth**.

## Scope (this pass)

### 1. Lock down Lab / Clinic / User / Doctor route access

Audit every `<ProtectedRoute allowedRoles=[…]>` in `src/App.tsx` against `MATRIX` in `src/lib/role-modules.ts`. Currently many routes list `'lab','clinic','user'` for screens those roles aren't supposed to see (production board, dispatch, kanban, expenses, analytics, CRM, audit, tools admin, etc.).

Approach: **make `MATRIX` the single source of truth**. Replace ad-hoc `allowedRoles` arrays with a helper:

```ts
<ProtectedRoute module="production">…</ProtectedRoute>
```

`ProtectedRoute` internally calls `canSee(role, module)`. Routes that need a finer permission still use `requirePermission`. This eliminates the drift that lets Lab into `/production`.

Lab will be restricted to: dashboard, submitted-cases, messages, notifications, assets (read-only). All other top-level routes will redirect to `/`.

### 2. Fix workbench media + assets not loading

Two distinct bugs:

- **Plan media in workbench**: `PatientDetail.tsx` renders plan attachments. Previous pass moved most paths to `<SignedLink>` / `<SignedImage>` but plan-card thumbnails and the asset gallery still call `file_url` directly. Audit `PatientDetail.tsx`, `PlanEditor.tsx`, `GlobalAssets.tsx` and route every `file_url`/`url`/`thumbnail_url` originating from `case-files` bucket through `useAssetUrl`.
- **RLS on storage**: confirm `can_access_storage_path` covers Lab role read paths for assets they're scoped to (via `user_assignments`). If Lab is the owner role and the asset's patient is in their company/clinic scope, allow signed-URL read.

Asset detail "More" popup rendering behind the tab is a `z-index` issue in `AssetDetailDrawer` — set the dialog/popover to `z-50` (above the tab strip which is `z-40`).

### 3. "Production / 1 job" in workbench redirects to dashboard

Root cause: the workbench tab's "Production jobs" chip links to `/production/jobs/:id`. Lab hits the route, `ProtectedRoute` rejects them, redirects to `/`. After fix #1, the link itself will be hidden for Lab (chip only renders when `canSee(role,'production')`).

For non-Lab roles where the click currently still fails, change the link to the relational job-detail drawer instead of a full-page route, so it opens in-context on the workbench.

### 4. Command Center toggle

`CommandCenter.tsx` checks `isEnabled('command_center')` but there's no admin UI to flip the flag. Add a "Feature flags" card in `src/pages/Settings.tsx` (admin-only) listing rows from `app_feature_flags` with a `Switch` per flag, writing back via an admin-guarded update. Also surface it on `AdminPermissionsMatrix` so admins find it where they expect.

### 5. Cross-cutting wiring sweep

For each module the user listed — presets, billing/financials, case project tabs, asset management (visibility/watermark/downloadable), companion link, aligner — verify:

- Sidebar entry uses `canSee(role, module)`.
- Route in `App.tsx` uses the matching module guard.
- In-page action buttons (download, share, watermark toggle) wrapped in `<Can module=… action=…>`.
- DB RLS already allows the role; if not, flag as out-of-scope (RLS is touched only where a UI gate exposes data the user can't actually read).

Output an updated `docs/role-journeys.md` table listing every role × module × access level so this never drifts again.

## Out of scope (intentionally)

- Email infra (you said you'll reconfigure on the other workspace).
- New features. This is hardening only.
- Re-architecting the RBAC table — current `permissions` / `role_permissions` / `user_permission_overrides` design stays; we just *use* it consistently in the UI layer.

## Technical changes

| File | Change |
|---|---|
| `src/components/ProtectedRoute.tsx` | Add `module?: ModuleKey` prop; gate via `canSee(role, module)` |
| `src/App.tsx` | Replace ~40 `allowedRoles=[…]` with `module="…"` |
| `src/lib/role-modules.ts` | Trim `lab`/`clinic`/`user`/`doctor` matrices to the intended set; add any missing module keys |
| `src/components/Sidebar.tsx` | Replace inline `isAdmin || isFoo` literals with `canSee(role, module)` |
| `src/pages/PatientDetail.tsx` + `PlanEditor.tsx` + `GlobalAssets.tsx` | Route remaining raw `file_url` reads through `useAssetUrl`/`SignedLink`/`SignedImage`/`SignedAudio`/`SignedVideo` |
| `src/components/AssetDetailDrawer.tsx` (or equivalent popover) | Bump `z-index` above the tab bar |
| `src/pages/Settings.tsx` | Add admin "Feature flags" card; insert/update rows in `app_feature_flags` |
| `docs/role-journeys.md` | Updated role×module access matrix |

## Verification

After implementation, for each role (admin, doctor, coordinator, receptionist, customer_agent, sales, production, designer, dispatch, accounts, lab, clinic, user, patient) confirm:

1. Sidebar renders only the matrix-allowed modules.
2. Typing a denied route in the URL redirects to `/`.
3. Workbench shows plan media, audio, PDFs, gallery thumbnails via signed URLs.
4. Asset "More" menu opens in front of the tab strip.
5. Admin can toggle Command Center on/off in Settings, and `/command` reflects it within the cache window.

## Question before I start

The list is long but mechanical. Two confirmations:

- **Lab role read-access to assets**: should Lab see *all* assets across their assigned clinics/companies, or only assets attached to patients they're explicitly assigned? (Current code says company-scoped.)
- **Doctor role on production**: keep doctors fully out of `/production` and `/dispatch` (current `MATRIX`), or allow read-only view of their own patients' jobs? Either is defensible — confirm so I gate it correctly.
