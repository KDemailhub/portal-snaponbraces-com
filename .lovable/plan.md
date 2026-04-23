

## Round 7 — Storage Hardening, RBAC Manual, Sub-module Permissions

### 1. Private `case-files` bucket + signed URLs

**Why now:** The bucket is currently public, so any leaked URL exposes patient images, scans, voice notes, and signed consents to the open internet with no audit trail. This is a HIPAA/DPDPA-reportable exposure.

**Changes:**
- Migration flips `case-files` to `public = false`; replaces the open SELECT policy with one gated by the same `can_access_patient` helper used everywhere else, derived from the object's first path segment.
- New edge function `get-signed-asset` — validates JWT, runs the access helper, returns a 5-minute signed URL.
- New helper `src/lib/asset-url.ts` — wraps `createSignedUrl()` with an in-memory `Map<path, {url, expiresAt}>` cache (TTL = expiresAt − 30s) so grids don't re-sign on every render.
- Refactor every `getPublicUrl('case-files', …)` call site (~14 files: `media-utils.ts`, `PatientPortal`, `SOAPNoteEditor`, `AlignerManageWidget`, `QuickCaptureSheet`, `GlobalAssets`, `PlanEditor`, `CaseSubmission`, `FilePreviewModal`, `AssetPickerDialog`, etc.) to use the helper.
- Add an UPDATE policy on `storage.objects` for `case-files` so re-uploads to the same path keep working.

### 2. Public share links — preserved + HIPAA advisory

Public `/journey/:token`, `/report/:token`, `/phase/:token` routes are intentional (clinicians forward them, patients view without an account). Two changes keep them working safely:

- **Server-side signing in `get-shared-report`:** the edge function continues to use the service role to mint short-lived signed URLs for media in the response payload, so unauthenticated viewers still see images/video/audio without the bucket being public.
- **HIPAA/PHI advisory popup** at the top of every public share view (`ReportView`, `JourneyView`, phase view):
  - First visit per token shows a modal: *"This page contains protected health information. Anyone with this link can view it. Do not forward, screenshot, or post this link publicly. By continuing, you confirm you are an authorized recipient."* with **Continue** / **Close** buttons.
  - Acceptance stored in `localStorage` keyed by token so repeat views show only a slim persistent banner ("Sensitive medical content — handle per HIPAA/DPDPA").
  - Print stylesheet hides the banner; PDF export footer adds the same notice.
  - **Audit trail:** each share-link load logs to a new `share_link_views` table (token, ip-hash, user-agent, viewed_at) so admins can see who accessed shared content. Token-owner admins get a weekly digest.
- **Token hardening:** add optional `expires_at` (default 90 days) and `revoked_at` columns to share-token tables; share dialogs gain "Revoke link" and "Set expiry" controls.

### 3. RBAC-scoped Interactive Manual

- New table `manual_topics` (`slug`, `title`, `body_markdown`, `module`, `action`, `roles[]`, `route_hints[]`, `order`, `updated_at`) with admin-only write RLS, authenticated read.
- New `/help` page with left-rail topic list + content pane; topics filtered through `usePermissions().can(module, action)` so each user only sees recipes for things they can actually do.
- Header gets a `?` button (and `?` keyboard shortcut) that opens `/help` filtered to the current route via `src/lib/manual-routes.ts`.
- New `/admin/manual` editor (admin-only) — list/create/edit/delete topics, markdown preview, role/module/action selectors.
- Markdown rendered with a lightweight existing-stack-friendly renderer (no new heavy deps).
- Seed ~25 task-recipe topics in plain language: capture photos, submit a case, approve a plan, confirm aligner change, record a payment, generate an invoice, move a job through the pipeline, mark dispatch shipped, use Quick Capture, switch role context (admin), manage permissions (admin), use the Action Center, run a Global Search, export data (admin), patient: book appointment / sign consent / upload progress photo, etc. Strictly task-oriented — no concept reveals.

### 4. Sub-module (resource-level) permissions

Fully backward-compatible extension of the existing `(module, action)` model:

- Migration adds nullable `resource text` column to `permissions`, `role_permissions`, `user_permission_overrides` (NULL = applies module-wide, today's behavior).
- New examples unlocked:
  - `billing.approve` → `invoice`, `expense`, `receipt`, `credit_note`
  - `clinical.edit` → `findings`, `notes`, `procedures`, `consents`
  - `production.edit` → `job`, `dispatch`, `inventory`
  - `settings.administer` → `presets`, `templates`, `users`, `manual`
- `has_permission(_user, _module, _action, _resource default null)` SQL function: resource-specific deny wins; otherwise resource-specific grant; otherwise module-wide rule.
- `usePermissions().can(module, action, resource?)` and `<Can module action resource?>` mirror the same precedence client-side.
- `PermissionMatrixDialog` gains a per-cell "Drill into resources" expander, only shown when the module declares resources in `src/lib/permission-resources.ts`. Modules without resources stay compact.

### 5. Wiring + speed pass

- Audit every route in `App.tsx` — confirm `requireAdmin` / `allowedRoles` / `requirePermission` coverage; upgrade role-only gates that should be permission-gated.
- Verify every `supabase.channel(...)` has matching `removeChannel` cleanup (spot-check `usePermissions`, `useAuthBootstrap`, `useNotifications`, `Layout`).
- Bundle: dynamic-import `recharts` in `Analytics.tsx` and `FinancialDashboard.tsx`; lazy-load `jszip` only when an export runs in `/admin/exports`. Target ~120 kB main-bundle reduction.
- Narrow `PermissionsProvider` realtime to only the current user's `user_permission_overrides`; rate-limit role-default refresh to once per 60s.
- `tsc --noEmit` + `vite build` after each batch.

### Implementation batches

1. Storage privatization + signed-URL helper + call-site refactor + share-link server-side signing.
2. Public share-link HIPAA advisory + `share_link_views` audit + token expiry/revocation.
3. Sub-module permissions schema + resolver + hook/`<Can>` update + matrix UI expander + resource registry.
4. Manual schema + `/help` + `/admin/manual` + `?` shortcut + 25 seeded topics.
5. Speed + wiring sweep (bundle splits, realtime narrowing, route-guard audit, cache verification).

### Verification

- Direct GET on a known `case-files` URL while logged out → 403.
- `/journey/:token` still renders all media for an unauthenticated viewer; shows HIPAA advisory once, then slim banner.
- Print/PDF export retains compliance footer.
- Admin can revoke a share link → next access returns 410 Gone with a friendly screen.
- Dispatch user `/help` shows only dispatch/comms/asset topics; admin sees all.
- Setting `billing.approve.credit_note = deny` for user X hides only the credit-note approve button; invoice approve still works.
- `tsc --noEmit` + `vite build` green; main bundle ≤ ~640 kB.

