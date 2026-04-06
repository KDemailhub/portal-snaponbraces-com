

# Phase Link + Asset Tagging UX + Email Setup

## Part A: Phase Share Link in Full Project View

**Problem**: `copyShareLink` in `PatientDetail.tsx` only handles `'plan' | 'journey'` types. No phase link button exists.

**Fix**:
- Update `copyShareLink` to accept `'phase'` type, mapping to `/phase/` path
- Add a "Copy Phase Link" button in the phase header area (~line 842-860) next to Rename/Delete, visible when the phase has a `share_token`
- Need to include `share_token` in the Phase interface and fetch query

## Part B: Tag Presets System

**New file: `src/lib/tag-presets.ts`**
- Export `CLINICAL_TAG_PRESETS` array with categories:
  - Intraoral: Frontal, Right Buccal, Left Buccal, Upper Occlusal, Lower Occlusal
  - Extraoral: Frontal, Lateral, Oblique, Smiling
  - 3D/STL: Upper, Lower, Bite
  - Radiograph: Panoramic, Cephalometric, CBCT, Periapical
  - Document, Other
- Admin can add new presets to this list (stored in a `presets` row with `type = 'tag'` or a simple DB table — but to avoid migration, we can use the existing `presets` table with `category = 'tag'`)

**RBAC for tags**:
- Non-admin users can only select from preset tags during upload — no free-text custom tags
- Admin can add/edit/delete/rename tags globally; renaming a tag updates ALL assets with that tag via a bulk update query
- Tag presets managed via admin Settings or Global Assets page

## Part C: Tag Selector Component

**New file: `src/components/TagSelector.tsx`**
- Compact chip-based UI showing preset tags as toggleable chips
- For admin: includes free-text input to add custom tags
- For non-admin: preset chips only, no free-text
- Used in: CaseSubmission attachments, PlanEditor media, CommunicationHub attachments

## Part D: Asset Picker in Case Submission

- Import and integrate `AssetPickerDialog` into `CaseSubmission.tsx`
- Add "Pick from Library" button next to file upload area
- After file selection (upload or library pick), show `TagSelector` below each file thumbnail
- Tags stored on asset record when synced

## Part E: Enhanced Global Assets

**Updates to `GlobalAssets.tsx`**:
- Multi-tag filter (select multiple tags to narrow)
- Search matches tags + context chips (patient name, plan name, category, original_name)
- Partial match on tag text
- Non-admin users: can only apply preset tags to assets they own; cannot create/rename/delete tags
- Admin: full tag CRUD + bulk rename (rename updates all assets with old tag to new tag)
- Admin tag management section: list all unique tags, rename, delete across all assets

## Part F: Email Integration

The project has a custom domain (`portal.snaponbraces.in`) but no email domain is configured yet. The first step is setting up the email domain through the Lovable Cloud email setup dialog. Once verified, we can scaffold transactional email functions to send notifications on events like plan published, invoice created, case submitted, etc.

## Files to Create/Modify

| File | Action |
|------|--------|
| `src/lib/tag-presets.ts` | **New**: Clinical tag preset constants + helper functions |
| `src/components/TagSelector.tsx` | **New**: Reusable RBAC-aware tag chip selector |
| `src/pages/PatientDetail.tsx` | Add phase share link; update `copyShareLink` to handle `'phase'` type; add `share_token` to Phase interface/query |
| `src/pages/CaseSubmission.tsx` | Integrate `AssetPickerDialog` + `TagSelector` for attachments |
| `src/pages/GlobalAssets.tsx` | Multi-tag filter, enhanced search, admin tag rename/delete, RBAC tag editing |
| `src/components/AssetPickerDialog.tsx` | Add tag filter chips in picker |
| `src/components/CommunicationHub.tsx` | Add `TagSelector` for attachments |
| `src/pages/PlanEditor.tsx` | Add `TagSelector` for media uploads |

## Database Consideration

Tag rename requires a bulk update: `UPDATE assets SET tags = array_replace(tags, 'old_tag', 'new_tag')`. This uses existing RLS (admin can update all assets). No schema migration needed — the `tags text[]` column already exists.

Admin-managed preset tags can be stored using the existing `presets` table with `category = 'tag'` and `name` as the tag value, avoiding a new migration.

## What Is NOT Changing
- RLS policies
- Route structure
- Edge functions (until email is set up)
- Media persistence logic
- Archive/restore behavior

## Email Setup — Next Step

To proceed with email notifications, the first step is configuring your email domain. This lets emails come from your own brand (e.g., `notify@portal.snaponbraces.in`) instead of a generic address, improving deliverability and trust.

<lov-actions>
<lov-open-email-setup>Set up email domain</lov-open-email-setup>
</lov-actions>

