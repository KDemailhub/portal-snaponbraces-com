

## Three fixes + one new feature

### Part 1 — Why "Command Center disabled" & navigation feels dead (root cause)

The `app_feature_flags` table is **empty in the database**. The code reads each flag (`command_hub`, `command_center`, `knowledge_engine`) and treats "missing row" as `false` → so:
- `/command` shows the "disabled" card,
- `CommandHub` falls through to `CommandCenter` (also disabled),
- `/agent/ingest` (Knowledge Engine) shows its "disabled" card,
- the navigation pane in the Hub is rendered but most actions silently no-op.

There is **no admin UI** to toggle flags today, so even an admin can't enable them from the app.

**Fix:**
1. Seed the three flags as `enabled = true` (database insert): `command_hub`, `command_center`, `knowledge_engine`.
2. Add a small **Feature Flags** card in `Settings` (admin-only) listing all rows from `app_feature_flags` with a switch per flag — calls `update` on the row and `refreshFlags()` to bust the in-memory cache. So future flags are toggle-able without DB access.
3. After enable, the Hub becomes the active landing surface for every non-patient role; admins and users both see the same intent bar + chips + widget stack (RBAC continues to gate which chips/modules appear, exactly as designed).

### Part 2 — Knowledge Engine made functional

Currently the brain has **0 documents and 0 chunks**, so every query returns "No matching context".

**Fix in two parts:**
- **Surface it for everyone (read), admin-only ingest** (already correct): keep `/agent/ingest` admin-only, but expose **"Ask the Knowledge Engine"** widget on the Hub for all staff roles (already wired in `BrainQueryWidget` / `CommandCenter`).
- **Empty-state UX**: when `kb-query` returns `{ empty: true }`, show a friendly inline panel with a one-click "Open ingestion" link (admins) or "Ask an admin to upload knowledge" (others) — replaces the silent "No information found." string.
- **Quick seed path**: in the new Settings flag panel, add an "Ingest sample SOPs" button (admin only) that posts a few starter notes via `kb-ingest` so the engine isn't empty on first use. (Optional — only runs when admin clicks.)

### Part 3 — Sidebar / browse-all-cases on `/`

You can press `/` to focus the intent bar but can't see the full list of cases from the Hub. The **Sidebar already exists** with "Cases" and the patient browser, but on the Hub (`/`) the layout hides it for non-mobile in some renders. Confirm via `Layout.tsx` → ensure the Sidebar mounts on `/` for staff (it does today, but the Hub page wraps itself in a fullscreen gradient that visually competes). Add a small **"Browse all cases →"** link in the Hub header that opens the existing Sidebar **Projects pane** (sets `projectsPaneOpen=true`) so users have an obvious entry point without learning the keyboard shortcut.

### Part 4 — New feature: **Quick Capture Inbox** (the "data dump" you described)

A per-user scratch area to dump fragments now and triage to the right place later. Mobile-first, admin-supervisable, fully RBAC.

#### Capture shape
Each capture row holds **any combination** of:
- Free text note
- Teeth notations (reusing existing `ToothChartSelector` with `ToothSelection[]`)
- Media attachments (images/audio/video/files via existing `case-files` bucket)
- Optional date/time tag
- Optional patient hint (typeahead; not required — captures can be unassigned)
- Free-form labels (chips)

Status lifecycle: `pending` → `attached` (auto when assigned somewhere) → `archived` (manual) → `is_deleted` (soft).

#### Where it can be attached (one click from a capture row)
- New Project / Case Request (prefills patient, attaches media)
- Existing Patient → Asset (with tags)
- Plan section (image/video/audio/notes)
- Phase note / Procedure execution finding
- Clinical Finding (uses tooth notations directly)
- Communication / Plan comment

The "attach" action **moves** the media references and copies the text into the destination, then flips the capture's status to `attached` with a back-link (`attached_to: { type, id }`). Originals stay in `case-files` for audit.

#### Database (new tables)
- `quick_captures(id, user_id, body_text, teeth jsonb, captured_at, suggested_patient_id, labels text[], status text, attached_to jsonb, created_at, updated_at, is_deleted)`
- `quick_capture_attachments(id, capture_id, file_url, file_name, file_type, file_size, created_at)`

Indexes: `(user_id, status, created_at desc)`, `(suggested_patient_id)`.

#### RLS
- `SELECT/INSERT/UPDATE/DELETE` allowed where `user_id = auth.uid()`.
- Admin can `SELECT/UPDATE/DELETE` everyone's rows (`has_role(auth.uid(), 'admin')`).
- Attachments inherit access via `EXISTS (capture)` policy.

#### UI surfaces
- **Floating Capture button** (mobile FAB / desktop pill) on every page except `/auth`, `/kiosk`, public share routes — opens a sheet with the form (text, ToothChart, media uploader, date/time, optional patient picker, labels). Voice dictation reuses `useVoiceIntent` for the text field.
- **Inbox page** at `/inbox`:
  - Card list of pending captures (latest first), filterable by label / has-media / date / has-teeth.
  - Per-card actions: **Edit**, **Attach to…** (modal with destination chooser + smart suggestions based on patient hint and labels), **Archive**, **Delete** (soft).
  - Bulk select to attach the same destination.
- **Admin "All users' inbox"** at `/inbox/all`:
  - Live-search filter by user (typeahead from `profiles`), status filter, label filter, date range.
  - Same edit/delete/attach actions on any user's row.
  - Aggregate counts ("12 pending across 4 users").
- **Sidebar entry**: new "Quick Capture" item under the user section with a numeric badge (count of own pending captures); admins additionally see "Inbox – all users" under admin section.
- **Allied module touchpoints**:
  - In Plan Editor, Case Submission, Patient workbench → an **"Attach from inbox"** button next to existing upload controls; opens the user's pending captures filtered to relevant media type.
  - **Archives page** gains a "Captures" tab listing `archived` + `is_deleted = true` captures with restore.

#### Smart suggestions (deterministic — no AI hallucination)
When user clicks "Attach to…", we compute candidate targets:
- If `suggested_patient_id` set → suggest that patient's most-recent open phase, draft case request, or active plan.
- If labels include `xray`, `intraoral`, `stl`, etc. → suggest matching plan section types.
- If teeth notations present → suggest "Create Clinical Finding".
Suggestions appear as the top 3 chips above the full destination picker.

#### Performance & responsiveness
- All capture queries scoped by `user_id` with index → O(log n).
- Mobile-first sheet (`Drawer` on `<md`, `Dialog` on ≥`md`).
- Attachments upload directly to `case-files` (existing bucket) using stable storage paths; the Inbox card uses a thumbnail strip with lazy-loaded `<img loading="lazy">`.
- React Query caches captures with `staleTime: 30s` + realtime channel `quick_captures:${user.id}` to update badges instantly.

#### Security
- Tight RLS as above.
- No row leaks across users (admin-only via `has_role`).
- Storage uses existing `case-files` (public bucket — already accepted in your project's storage memory). Attachments go under `quick-capture/${user_id}/...` so admin cleanups can scope by prefix.

### Files touched

- **DB migrations**: seed feature flags row; create `quick_captures` + `quick_capture_attachments` tables, indexes, RLS, realtime publication.
- **New pages**: `src/pages/Inbox.tsx`, `src/pages/InboxAll.tsx` (admin).
- **New components**: `src/components/quick-capture/QuickCaptureFAB.tsx`, `QuickCaptureSheet.tsx`, `CaptureCard.tsx`, `AttachToDialog.tsx`.
- **New hook**: `src/hooks/useQuickCaptures.ts` (list, create, update, attach, archive).
- **Edits**:
  - `src/App.tsx` — add `/inbox`, `/inbox/all` routes; mount `<QuickCaptureFAB />` globally (with same hidden-route filter as `MiniHubPill`).
  - `src/components/Sidebar.tsx` — Quick Capture entry + admin "All users' inbox" + count badge.
  - `src/components/MoreDrawer.tsx` — same entries on mobile.
  - `src/pages/CommandCenter.tsx` — improve KB empty state with admin link.
  - `src/components/hub/BrainQueryWidget.tsx` — same empty-state polish.
  - `src/pages/CommandHub.tsx` — add "Browse all cases" header link that opens Sidebar projects pane.
  - `src/pages/Settings.tsx` — admin **Feature Flags** card (toggle command_hub / command_center / knowledge_engine and any future flags).
  - `src/pages/AdminArchives.tsx` — add "Captures" tab.
  - `src/pages/PlanEditor.tsx`, `src/pages/CaseSubmission.tsx`, `src/pages/PatientDetail.tsx` — small "Attach from inbox" buttons next to media uploaders (non-disruptive additions).

### Out of scope (flag for later, won't touch this pass)

- Vector embeddings for `kb_chunks` (M2.5 already noted in `kb-query`).
- AI auto-routing of captures to suggested destinations (current plan uses deterministic rule chips).
- Push notifications for new admin-inbox items.

### Expected outcome

- Command Hub, Command Center and Knowledge Engine become live for everyone (RBAC unchanged).
- Admins gain a one-click toggle UI for feature flags.
- A grounded brain with a clean empty-state when no docs uploaded.
- A complete, mobile-friendly Quick Capture system with per-user privacy, admin oversight, smart attach suggestions, and integration with archives + plan/case/asset/finding modules.
- No regressions to existing performance work; new tables are user-scoped and indexed.

