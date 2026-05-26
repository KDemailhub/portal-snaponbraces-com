## 1. Companion-share asset bug (the share icon on asset cards)

**What it does today:** `shareToCompanion()` in `GlobalAssets.tsx` inserts a `patient_companion_records` row holding the asset's `file_url`. The patient's companion link (`/companion/:token`, `PatientPortalPublic.tsx`) lists those records. Media doesn't render because `file_url` is now a **private `case-files` path** — the public viewer has no session, so it can't mint a signed URL client-side, and the row stores the bare path (or a legacy public URL that no longer works).

**Fix:**
- Server-side resolution in `get-shared-report` (and the companion-records reader path) — for every `patient_companion_records.file_url`, extract the case-files path and mint a 1 h signed URL with the service role, exactly like we already do for plan-section media. Send the signed URL inside the payload.
- Stamp `mime_type` and a derived `kind` (`image|video|audio|pdf|other`) on the record at insert time so the portal renders the right element (image / `<video>` / `<audio>` / download tile) — today it always tries an `<img>`.
- Apply the global watermark overlay to images and a download veneer on video/audio per `branding_settings.allow_companion_download`.
- Toast becomes "Shared — visible in companion link" and we surface the existing link from the patient's share settings inline so the user can copy it from the asset card directly.

**Companion-share scope = single asset** (per your answer): no parent-context viewer, no extra sibling list. The asset just becomes visible inside the existing companion mini-app's "Photos / Files" section.

## 2. Global Assets & Global Messages for non-admin roles

Today both pages redirect non-admins to dashboard. Change to a **read-only scoped view**:

- **RLS already exists** via `can_access_patient(_user_id, patient_id)`. Make both pages query with that filter and remove the front-end `isAdmin` redirect.
- Hide destructive controls (bulk delete, permanent delete, edit caption, share-to-companion) for non-admins; show only View + Download.
- **Download path** routes through a new `get-watermarked-asset` edge function that:
  - Checks the user's `asset_access_policy` (own vs others, download own/others).
  - If `force_watermark_on_download = true`, watermarks images server-side (Sharp) and streams; PDFs get a stamped footer; video/audio fall back to a watermarked still + original (we'll skip in-stream WM for now to avoid corruption risk).
  - Returns 403 with a clear message when policy forbids.
- Same pattern for **Global Messages**: scope server-side, hide moderation actions, but allow read + reply for users who can access the conversation.

## 3. Tools — per-tool + per-category assignment

Extend the existing `tools` table:

```text
tools                              tool_assignments (new)
─────                              ────────────────
id                                 id
code               ◀───────────    tool_code           (nullable)
name                               category_code       (nullable)
category_code      ◀──────┐        scope               'role' | 'user'
…                         │        scope_id            text (role name) or uuid (user_id)
                          │
                          └────── exactly one of tool_code / category_code is set
```

Resolution order (most → least specific):
1. user override on the tool
2. user override on the category
3. role grant on the tool
4. role grant on the category
5. fallback: admin only

UI:
- **Admin → Tools Library**: per-row "Access" button opens a sheet with two tabs (Roles, Specific users) and a Category toggle "apply to whole category".
- The existing `Tools` page filters out tools the current user has no resolved access to.
- `useToolAccess(toolCode)` hook caches per-session, drives both the menu and the `/tools/:code` route guard (returns 403 page instead of dashboard redirect).

Same pattern is wired into the **MoreDrawer** so a tool granted to a `lab` user shows up automatically without code changes.

## 4. Performance — safe wins + realtime audit

**Safe wins**
- Add the indexes flagged by `supabase--linter` (most are on `patient_id`, `created_at`, `kind` foreign keys).
- Paginate Global Assets / Global Messages / Notifications (server-side `range()`), default 60 rows; current implementations pull up to 1000.
- Memoise heavy renders in `PatientDetail` workbench (`useMemo` around section-derivation, `React.memo` on AssetCard/SectionCard) and split the timeline chart into a lazy chunk.
- Fix the audio-section duplicate (already started) by collapsing empty placeholder + transcript rows in the section reducer.

**Realtime audit**
- Today many components mount their own channel; in `PatientDetail` alone there are 6+ subscriptions firing overlapping invalidations.
- Consolidate into a single `useRealtimePatient(patientId)` provider that fans out via a tiny pub/sub. We already have a skeleton; finish it and migrate the noisy callers (PatientDetail, AssetGrid, BillingPanel, PlanEditor, MessagesPanel).
- Debounce React-Query invalidations (`setTimeout 250 ms`, coalesced by query key) so a burst of postgres_changes events doesn't trigger a refetch storm.
- Add a dev-only counter that warns in console when a channel re-subscribes within 2 s of unsubscribing (regression guard).

No route-level code splitting or vendor-bundle work in this pass — keeping risk low per your choice.

## 5. Wiring verification (mandatory before sign-off)

For each change above:
- Log in as **lab**, **clinic**, **doctor**, **user** roles via the existing impersonation tool and walk: Global Assets → download → Tools → companion link from a known patient.
- Run `supabase--linter` after the migration and resolve every advisory.
- Run the existing `scripts/lint-project-surfaces.mjs` and the notification-coverage linter to catch any surface that lost its access guard.
- Snapshot test: open `/patient/62610dfd-…` (Chris Magala), confirm Audio section is single, plan media renders, Assets tab shows all 32 files with thumbnails.

## Technical details

- **Migrations**: `tool_assignments` table + RLS (admin RW, all authenticated read), helper RPC `can_use_tool(_uid, _code) returns boolean`; index additions on `patient_companion_records(patient_id, created_at)`, `assets(patient_id, kind)`, `messages(patient_id, created_at)`.
- **Edge functions**: new `get-watermarked-asset`; extend `get-shared-report` to resolve companion-record file_urls; both reuse `extractCaseFilesPath()` from `src/lib/asset-url.ts` (mirrored server-side).
- **Files touched (frontend)**: `GlobalAssets.tsx`, `Messages.tsx`, `PatientPortalPublic.tsx`, `PatientDetail.tsx`, `Tools.tsx`, `ToolsLibrary.tsx`, `MoreDrawer`, new `src/hooks/useToolAccess.ts`, new `src/components/admin/ToolAccessSheet.tsx`, new `src/hooks/useRealtimePatient.ts` (replaces ad-hoc channels).
- **No behaviour change for admin** — every new gate short-circuits when `isAdmin`.
- **Rollback**: each migration is additive; new edge functions don't replace existing ones; the redirects we remove are guarded behind the same `can_access_patient` RLS so removal can't leak data.

## Out of scope (call out if you want them in)

- Full RBAC sweep of Billing / Aligners / Production (separate role-by-role pass).
- Route-level code splitting / bundle analysis.
- In-stream video/audio watermarking (would need ffmpeg in an edge function).
