

# Asset Tagging, Picker & Enhanced Search System

## What's Being Built

### 1. Tags Column on Assets Table
Add a `tags text[] DEFAULT '{}'` column to the `assets` table. This allows users and admins to tag assets with searchable keywords.

### 2. Tag Management in Global Assets
- Each asset card/row shows its tags as small badges
- Click to add/edit tags: inline tag input with autocomplete from existing tags
- Admin can tag ANY asset; non-admin users can tag assets they have access to
- Bulk tag: select multiple assets → "Add Tag" button applies a tag to all selected
- Search includes tag matching (partial + complete)
- New filter dropdown: filter by tag

### 3. Reusable Asset Picker Dialog (`AssetPickerDialog.tsx`)
A new shared component that can be invoked from anywhere in the app:
- Opens as a dialog showing all accessible assets (scoped by RBAC)
- Live search, category filter, tag filter, sort by date/name
- Grid/list view toggle
- User selects one or many assets → returns selected file URLs
- Used in: PlanEditor (image/video/audio sections), CommunicationHub (chat attachments), CaseSubmission (attachments)
- Each upload button becomes a split choice: "Upload from device" or "Pick from library"

### 4. Restored Media Fix
The current soft-delete restoration sets `is_deleted = false` on the asset row, but the plan section's `file_url` may still point to the correct storage URL. The issue is the `softDeleteRemovedMedia` function: when a plan is re-saved, it compares current media keys and soft-deletes anything not in the current set. If a plan was loaded without its media (due to blob URL loss), re-saving would soft-delete the asset.

**Fix**: When loading existing plan sections in PlanEditor, skip sections where `file_url` is a blob URL and instead resolve from `data_json.storage_path` using `resolveMediaUrl`. This is already implemented but may not trigger for restored items if `is_deleted` was toggled back. The real fix: ensure `fetchPlan` in PlanEditor uses `resolveMediaUrl` for all media sections on load.

### 5. Auto-Tagging on Asset Creation
When `syncMediaToAssets` creates/updates an asset, automatically add context tags:
- Source plan name, phase name, project name as tags
- Case request attachments get tagged with request type + patient name

---

## Database Migration

```sql
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS tags text[] DEFAULT '{}';
```

No RLS changes needed — existing asset policies already control access. The `tags` column is just metadata on the same rows.

---

## Technical Implementation

### New Component: `src/components/AssetPickerDialog.tsx`
- Props: `open`, `onClose`, `onSelect(files: {url, name, type}[])`, `multiSelect?`, `filterTypes?` (e.g. `['image']`)
- Fetches assets from `assets` table + `plan_sections` (same logic as GlobalAssets `fetchAssets` but lighter)
- Applies RBAC via `useUserScope().canAccessPatient`
- Search across `original_name`, `tags`, `patient_name`, `category`
- Returns selected assets as `{url, name, type, size}[]`

### Modified: `src/pages/PlanEditor.tsx`
- Image/video/audio upload buttons: add secondary "Pick from Library" option
- When user picks from library, insert the selected file URL directly (no re-upload needed)
- On load, ensure `resolveMediaUrl` is used for all media sections

### Modified: `src/components/CommunicationHub.tsx`
- Add "Pick from Library" button next to the attachment paperclip
- Selected assets added to `pendingFiles` display as already-uploaded URLs

### Modified: `src/pages/GlobalAssets.tsx`
- Add tags display on each card/row
- Add inline tag editor (click tags area → input with comma-separated entry)
- Add tag filter dropdown (populated from distinct tags across assets)
- Search includes tag matching
- Bulk "Add Tag" button when items selected (admin only)

### Modified: `src/lib/media-utils.ts`
- `syncMediaToAssets`: accept optional `tags` parameter, merge with existing tags on upsert

---

## Files to Create/Modify

| File | Action |
|------|--------|
| `supabase/migrations/...` | Add `tags text[]` column to assets |
| `src/components/AssetPickerDialog.tsx` | **New**: Reusable asset picker with search/filter |
| `src/pages/GlobalAssets.tsx` | Add tag display, editing, filtering, bulk tagging |
| `src/pages/PlanEditor.tsx` | Add "Pick from Library" option for media sections |
| `src/components/CommunicationHub.tsx` | Add "Pick from Library" for chat attachments |
| `src/lib/media-utils.ts` | Add tags support to syncMediaToAssets |

## What Is NOT Changing
- RLS policies (tags is just a column on existing table)
- Route structure
- Share link behavior
- Media persistence core logic
- Edge functions

