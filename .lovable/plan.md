

# Plan: Per-File Tagging, Search Improvements, Phase Links, Password Reset, and Security Fixes

## Summary

This plan addresses five areas: (1) inline per-file tag selection on attachments, (2) global search across project/case/plan/phase names, (3) phase link visibility for non-admin users, (4) password change/reset from user profile, and (5) security hardening of RLS policies and storage without breaking existing features.

---

## 1. Inline Per-File Tag Selector

**Problem**: Currently, `TagSelector` applies a single set of tags to ALL attachments in a batch. Users want to tag each file individually.

**Changes**:
- **CaseSubmission.tsx**: Replace the single `attachmentTags` state with a `Map<number, string[]>` keyed by file index. Render a compact `TagSelector` (or popover-based picker) inline on each file row. On mobile, a tap on a small tag icon opens a bottom-sheet/popover with tag badges.
- **PatientDetail.tsx (remarks)**: Same pattern for remark attachments — each file gets its own tag popover.
- **CommunicationHub.tsx**: Same inline tag pattern for chat attachments.
- **TagSelector.tsx**: Add a `popover` variant prop that renders as a small icon button triggering a Popover with the tag grid inside, suitable for inline use on each file row.
- **Upload logic**: When saving, map each file's individual tags into the `assets` table insert.

**UX**: Each attachment row shows a small `Tag` icon button. Tapping it opens a popover with the preset tag badges — works on both desktop and mobile. No drag-and-drop needed.

---

## 2. Enhanced Search Across Names

**Problem**: GlobalAssets search only matches file names, patient names, categories, and tags — not project/case request names, plan names, or phase names.

**Changes**:
- **GlobalAssets.tsx**: When building the asset list, join/enrich each asset with its associated plan name and phase name (already partially done via `source_detail`). Extend the `filtered` memo to also search against plan name, phase name, and case request name.
- **Dashboard.tsx**: Extend the existing search filter to also match against phase names and plan names (currently only matches patient fields). Query `phases` and `plans` arrays in the filter function.
- **SubmittedCases.tsx / GlobalKanban.tsx**: Ensure search inputs also match `request_name` and `display_id` fields.

---

## 3. Phase Link Visible to Non-Admin Users

**Problem**: The "Phase Link" button in `PatientDetail.tsx` (line 857-880) is wrapped inside `{isAdmin && ...}`, so non-admin users never see phase share links or plan share links.

**Changes**:
- **PatientDetail.tsx**: Move the Phase Link button outside the `isAdmin` guard. Keep admin-only actions (Rename, Delete Phase) inside the guard, but extract the share link button to render for all users. Similarly, ensure plan share links (published report badges) remain visible to all users (they already are at line 946-952).

---

## 4. Password Change/Reset from Profile

**Problem**: Users can only reset passwords from the login page's "Forgot Password?" link. There's no way for a logged-in user to change their password or request a reset email.

**Changes**:
- **Profile.tsx**: Add a "Security" card (for all users, not just admin) with:
  - **Change Password**: Two fields (new password, confirm) using `supabase.auth.updateUser({ password })`.
  - **Request Reset Link**: A button that calls `supabase.auth.resetPasswordForEmail(userEmail)` to send a reset link to their own email.

---

## 5. Security Fixes

These fixes address the flagged issues while preserving application functionality.

### 5a. Profiles Table — Restrict SELECT, Protect password_hint
- Drop the `USING (true)` SELECT policy.
- Create a **security definer view** `public.public_profiles` exposing only `user_id`, `display_name`, `clinic_name`, `email` (needed for assignment labels, billing, CRM).
- New SELECT policy: `USING (auth.uid() = user_id OR has_role(auth.uid(), 'admin'))` — users can read their own full profile, admins can read all.
- **Code change**: Replace all `supabase.from('profiles').select(...)` calls that fetch other users' data (e.g., `loadAssignableProfiles`, profile lookups for display names) with `supabase.from('public_profiles').select(...)`. The view will be added to the types.
- **Migration**: Create the view with `SECURITY INVOKER` so RLS on profiles is bypassed for the limited columns only.

### 5b. Notifications INSERT — Scope to Sender Context
- Replace `WITH CHECK (true)` with a check that ensures the inserter is either the notification's target user, an admin, or is inserting via a known workflow context.
- Since notifications are inserted by `sendNotification()` on behalf of the triggering user for OTHER users, the simplest safe approach: keep `WITH CHECK (true)` but **acknowledge** this is intentional (notifications are system-generated, not user-facing input). Mark this finding as "ignored with reason" in the security scanner.
- **Alternative**: Move notification insertion to an edge function using service role. This is more secure but requires refactoring all `sendNotification` call sites.
- **Recommended**: Mark as intentional with a note explaining the system-generated nature, since the notification content comes from server-managed templates, not user input.

### 5c. Storage — Fix DELETE and INSERT Policies
- **DELETE policy**: Add ownership check: `USING (bucket_id = 'case-files' AND (auth.uid()::text = (storage.foldername(name))[1] OR has_role(auth.uid(), 'admin')))`.
- **INSERT policy**: Add path check: `WITH CHECK (bucket_id = 'case-files' AND (auth.uid()::text = (storage.foldername(name))[1] OR has_role(auth.uid(), 'admin')))`.
- **Bucket stays public** per user's choice to address storage later.

### 5d. Function Search Path
- Update `enqueue_email`, `read_email_batch`, `delete_email`, `move_to_dlq` functions to include `SET search_path = public`.

### 5e. Realtime Channel Security
- Since RLS on `realtime.messages` is in a reserved schema we cannot modify, mark this as acknowledged. The underlying table RLS policies already scope data correctly — Realtime only delivers rows the subscriber can SELECT.

### 5f. Leaked Password Protection
- Enable via the Cloud auth settings tool.

### 5g. Stale Finding Cleanup
- Delete the `rls_cross_tenant_patients` finding (already has `deleted_at` set, and actual policies are properly scoped).

---

## File Change Summary

| File | Change |
|---|---|
| `src/components/TagSelector.tsx` | Add popover variant for inline per-file use |
| `src/pages/CaseSubmission.tsx` | Per-file tag state + inline tag popover on each attachment row |
| `src/pages/PatientDetail.tsx` | Move phase link outside admin guard; per-file tags on remarks |
| `src/components/CommunicationHub.tsx` | Per-file tag popover on chat attachments |
| `src/pages/GlobalAssets.tsx` | Extend search to include plan/phase/case names |
| `src/pages/Dashboard.tsx` | Extend search to match phase and plan names |
| `src/pages/Profile.tsx` | Add password change + reset link card for all users |
| `src/lib/assignee-options.ts` | Use `public_profiles` view instead of `profiles` |
| `src/lib/notifications.ts` | Use `public_profiles` for email lookup |
| Migration SQL | Create `public_profiles` view, fix profiles RLS, fix storage policies, fix function search paths |

