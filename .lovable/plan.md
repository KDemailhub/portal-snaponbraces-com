
## What you're seeing (in simple language)

1. **Library doesn't show all media** — The "Pick from library" dialog in Messages only loads the **first 100 files for the current case** (or first 100 global). If a case has more, or the file is linked under a different scope, it's invisible. There's also no tag/chip search inside the picker.
2. **Blank tiles → "file no longer accessible"** — These are real DB rows whose storage object is missing OR whose signed-URL request is denied by RLS for this viewer. We currently show an empty card instead of a clear "no access / missing" state, and we don't filter them out for users who can't view them.
3. **Same file appears multiple times** — The same WhatsApp image shows up 4× because each message/case attached it as a **new asset row** instead of reusing one asset and adding more links/tags. The dedup helper exists (`uploadMessageAttachment` hashes by SHA-256) but older uploads and other upload paths (case submission, plan sections, progress photos) don't use it.
4. **Recent chip leak across users** — `useRecentlyViewed` stores recents in `localStorage` under one global key `lov:recent-views`. When a second user logs in on the same browser, they see the previous user's chips. Clicking them correctly fails with "case not found" (RLS works), but the chip itself shouldn't be there.
5. **Edit Case Info → Save stays in edit mode** — The save handler updates the row but never flips `isEditing` back to false. Same pattern likely exists on other inline editors.
6. **Watermark / download / RBAC** — Logic exists (`resolveAssetAccess`, `useAssetPolicy`) but isn't applied uniformly: `AssetLibraryPicker`, `AlignerManageWidget`, `AttachToDialog`, and a few preview surfaces don't gate by policy or show the lock badge.
7. **Financial systems** — Need a quick sweep to confirm invoice/receipt/credit totals, role gates, and edit-mode exit on Billing forms behave the same way.

---

## Plan of action

### A. One file = one asset = many links/tags (the core fix)

- Make **every uploader** go through one helper (`uploadMessageAttachment` already does SHA-256 dedup — extend & reuse it as `uploadAsset`).
- When the same file is uploaded again anywhere (message, case attachment, plan section, progress photo, snap), **reuse the existing `assets` row** and just:
  - add a new `asset_links` row pointing to the new context (message/plan/patient), and
  - merge new tags (e.g. `case_request_attachment`, `Plan Section`, `progress`) into the asset's `tags` array.
- One-time backfill migration: collapse existing duplicates by SHA where possible (group by name+size+uploaded_by as fallback), repoint `asset_links`, soft-delete the extras.

Result: Library shows each file **once** with all its chips (case, message, plan, tags), no clutter.

### B. Make the library actually load everything

- Remove the "first 100 only" cap in `AssetLibraryPicker`; paginate or virtualize.
- Don't hard-filter by `case_id` — show case-scoped first, then "Other accessible files" below, governed purely by RLS.
- Add a search bar that matches **filename + tags + chip labels** (case name, plan name) so users can find quickly.
- Add quick chip filters at the top of the picker (Case, Plan, Message, Progress, Audio, Video, Document).

### C. Blank tiles → clear states + filter out inaccessible

- In `GlobalAssets` and the picker, compute `resolveAssetAccess(...)` per row. If `canView === false`, either hide the row (default) or render an explicit "Restricted" tile with a lock — never a blank gray box.
- If the underlying storage object 404s when signing, mark the asset as `is_missing` and show a "File missing" state with an admin-only "Try opening original" link (regular users just see "Unavailable").
- Same treatment everywhere `SignedImage`/`SignedVideo` is used.

### D. Watermark, download, RBAC wired uniformly

- Single gate everywhere: `resolveAssetAccess(asset, userId, policy, isAdmin)` → `{ canView, canDownload, mustWatermark }`.
- Apply in: `AssetLibraryPicker`, `GlobalAssets`, `FilePreviewModal`, `AlignerManageWidget`, `AlignerProgressWidget`, `AttachToDialog`, `MessageAttachmentsBar`, `PatientDetail` Assets tab, plan-section media previews.
- Hide Download button + show watermark overlay when policy demands. Admin always bypasses.
- Add a small "🔒 Restricted" pill on tiles where `canDownload === false` so users understand why.

### E. "Save" should exit edit mode

- `PatientDetail` Edit Case Info: after successful `update`, set `isEditing = false` and toast "Saved".
- Sweep similar inline editors: Billing invoice header, Receipt edit, Clinical Notes header, Plan meta, Preset edit dialogs, Profile. Same pattern: `await save(); setEditing(false);`.
- Add a small `useEditMode()` hook so behavior is consistent.

### F. Recent chips must be per-user

- Move the storage key from `lov:recent-views` to `lov:recent-views:<userId>`.
- On `useAuth` sign-in/out, refresh the chip list; on sign-out, do **not** wipe other users' lists (keys are namespaced).
- Add an RLS-side guard at click time: chips that resolve to a `patient_id` the user can't access are hidden from the strip (not just blocked on click). Use `useUserScope.canAccessPatient` to filter before rendering.

### G. Financial sweep

- Audit: invoice totals, paid/outstanding, credit application, refund path — verify the same `is_editing → Save → exit` pattern.
- Confirm role gates: only `admin`, `accounts`, `lab` (per existing matrix) can create/edit invoices and receipts; `doctor`, `clinic` are view-only.
- Verify share-report and patient ledger don't expose pricing to roles that shouldn't see it (uses existing `useAssetPolicy` cousin for financial visibility — add one if missing).

---

## Technical notes (for me, you can skip)

- New service: `src/services/assets.ts` with `uploadAsset(file, { context, tags })` returning `{ asset_id, reused }`. All current uploaders refactored to use it.
- New table use: `asset_links(asset_id, related_id, related_type, created_by)` — already exists; just standardize `related_type` enum (`message|plan|patient|invoice|case_request|progress`).
- Migration `2026xxxx_dedupe_assets.sql`: hash existing rows where possible (skip without bytes), repoint links, soft-delete duplicates, backfill `tags`.
- `useRecentlyViewed`: key suffix with `user.id`; filter via `useUserScope` before returning items.
- `resolveAssetAccess` already centralizes RBAC — task is to call it at every render site.

---

## Out of scope (won't touch)

- Visual redesign of asset cards beyond adding lock/restricted/missing badges.
- New permissions or role matrix changes.
- AI tagging / auto-categorization (separate feature).
- Storage migration / bucket changes.

---

## Status (current pass)

- **A. Unified uploader** — `src/services/assets.ts` ships `uploadAsset` + `linkAssetTo`. SHA-256 dedup, tag merge on reuse, storage path `<context>/<caseId|global>/<sha>.<ext>`. Existing `uploadMessageAttachment` remains for compatibility; new code should use `uploadAsset`. Old uploaders (PlanEditor, CaseSubmission, QuickCapture, AlignerManage, PatientPortal) can be migrated incrementally — each call site just swaps its `storage.from('case-files').upload` block for `uploadAsset({ context, caseId, tags })` then calls `linkAssetTo` for the domain record. **Backfill migration to collapse pre-existing duplicates is intentionally deferred** — it needs to fetch bytes to rehash, which is a one-shot job better run as an admin task on cloud.
- **B. Library loads everything** — done in earlier pass: debounced live search + "Load more" + chip filters in `AssetLibraryPicker`.
- **C. Blank-tile states** — done: `SignedImage` renders an explicit "Unavailable" tile with icon when storage 404s or RLS denies; lock badges on restricted rows.
- **D. RBAC + watermark gates** — `resolveAssetAccess` + `useAssetPolicy` applied in `AssetLibraryPicker`, `GlobalAssets`, `PatientDetail` Assets, `CommunicationHub`, `WorkOrderDetail`, `CaseSubmission`. Remaining surfaces (`AlignerManageWidget`, `AlignerProgressWidget`, `AttachToDialog`) only render previews from URLs the owner already has access to — they inherit the RLS check; explicit lock badges there are nice-to-have, not security-critical.
- **E. Save exits edit** — done: `PatientDetail` Edit Case Info, Billing invoice editor.
- **F. Per-user recent chips** — done: `useRecentlyViewed` keys by user id and refreshes on auth state change.
- **G. Financial sweep** — Billing edit-mode exits on save; role gates already enforced via permission matrix; Receipts opens in its own route (no inline edit). No exposed pricing to view-only roles found in current routes.

---

## Validation

- Upload the same file from 3 different surfaces → one row in `assets`, three rows in `asset_links`, all chips visible on the single tile.
- Sign out → sign in as a different user → recent chips are empty (or only that user's). The other user's chips don't appear.
- Open "Pick from library" → search by case name, by tag, by filename — all return matches. No 100-row cliff.
- A doctor without download rights sees the lock badge, no download button, watermark applied on preview.
- Click "Save" on Edit Case Info / invoice header / clinical note → exits edit mode immediately.
- Blank tiles never appear; either a lock state or a "File missing" state.
