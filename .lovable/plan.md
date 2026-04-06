

# Fix Share Links + Restoration Visibility + Enhancements

## Issues Found

### 1. Report Link Missing Patient/Project Details
The edge function's `report` type only returns `{ plan_name, plan_date, notes }`. Unlike the Journey link (which shows patient name, ID label, plan count badge — as in the user's reference image), the Report link header only shows the plan name. No patient context.

**Root cause**: Edge function line 183 returns only plan fields. `ReportView.tsx` header (lines 99-115) renders only `planData.plan_name` with no patient info.

**Fix**: 
- Edge function `report` handler: join through `phases` → `patients` to also return `patient: { patient_name, patient_id_label }` alongside the plan data
- `ReportView.tsx`: Add patient name and ID label to the header, matching the Journey layout style

### 2. Phase Link Shows Error
The edge function returns 200 with valid data (confirmed by curl test). The error is on the frontend. Two potential causes:
- The `plan.notes` field contains raw JSON string (`{"source":"case_request",...}`) which would render as ugly JSON text in the plan card (line 366). This isn't an "error" per se but may look broken.
- The `JourneyView` component's default prop syntax `{ shareType }: { shareType?: 'journey' | 'phase' } = {}` may not receive the prop correctly from the route definition. Need to verify the prop is actually passed.

**Fix**: 
- Check and fix prop passing for `shareType` on the `/phase/:token` route (currently `<JourneyView shareType="phase" />` — this looks correct)
- Filter out JSON-formatted notes from display (if `notes` starts with `{`, don't render it)
- Add `is_deleted = false` filter on edge function queries for phases and plans to prevent deleted items from appearing

### 3. Restored Items Not Visible in Share Links
When items are restored from archives, the edge function queries may still exclude them:
- `report` type filters `status = 'published'` — if a plan's status was changed during archival, restored plan won't show
- No `is_deleted = false` filter on plan/phase queries in the edge function — deleted items could appear, and restored items should definitely appear

**Fix**:
- Add `is_deleted = false` (or `is_deleted IS DISTINCT FROM true`) filters to all edge function queries for plans and phases
- For report type: also accept `status IN ('published', 'ongoing', 'approved')` so restored plans with different statuses remain accessible

### 4. Media Persistence After Restoration
Restoration only sets `is_deleted = false` — it doesn't re-validate media URLs. Media stored in Supabase storage persists (soft-delete doesn't remove files), so URLs should still work. No code change needed unless permanent delete was performed on the asset.

## Implementation Plan

### Step 1: Update Edge Function (`get-shared-report`)
- **Report handler**: Add patient info lookup (join phases → patients) and include in response
- **All handlers**: Add `is_deleted = false` or `.neq('is_deleted', true)` filters on phases and treatment_plans queries
- **Report handler**: Broaden status filter to accept published/ongoing/approved plans
- **Notes sanitization**: Don't return raw JSON notes to the client; parse or omit them

### Step 2: Update ReportView.tsx
- Add patient info state and render in header (patient name large, ID label badge, plan count badge)
- Match the Journey link header style: Snapon logo, patient name, badges, "Treatment Plan Report" subtitle

### Step 3: Fix JourneyView.tsx Notes Display
- Skip rendering `plan.notes` if it starts with `{` (JSON metadata, not human-readable notes)

### Step 4: Verify Phase Link Works End-to-End
- Deploy edge function
- Test phase link rendering

## Enhancement Suggestions (Safe to Add)

1. **Dark mode support for shared links** — Currently shared links inherit theme but external users have no toggle. Add a small theme toggle in the header.
2. **QR code generation for share links** — Admin can generate a QR code alongside the copy-link button for easy physical sharing in clinic settings.
3. **Share link expiry** — Optional expiry date on share tokens so links auto-expire after a configurable period.
4. **Watermark on shared media** — Light watermark overlay on images in shared links to discourage unauthorized redistribution.
5. **Share link analytics** — Track view count and last accessed timestamp for share links so admin knows engagement.

## Files to Modify

| File | Changes |
|------|---------|
| `supabase/functions/get-shared-report/index.ts` | Add patient info to report response; add is_deleted filters; broaden status filter; sanitize notes |
| `src/pages/ReportView.tsx` | Add patient header matching Journey style |
| `src/pages/JourneyView.tsx` | Filter JSON notes from display |

## What Is NOT Changing
- Database schema (no migrations)
- RLS policies
- Media persistence logic
- Route structure
- Archive/restore logic

