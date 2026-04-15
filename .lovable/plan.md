

# Security Fixes + UX Polish + Bug Hardening Plan

## Security Fixes (Critical — 3 issues)

### 1. Storage Policies: Remove Duplicate Permissive Rules
The `case-files` bucket has conflicting policies that bypass folder-ownership checks:
- **INSERT**: "Authenticated users can upload" (unrestricted) overrides "Users can upload to own folder" → **Drop** the unrestricted one
- **DELETE**: "Authenticated users can delete own files" (unrestricted) overrides "Users can delete own files or admin" → **Drop** the unrestricted one

**Migration**: Two `DROP POLICY` statements on `storage.objects`.

### 2. Profiles Table: Restrict SELECT Policy
Current policy `Users can read all profiles` has `USING (true)` — exposes every user's email, display name, password hint. 
**Fix**: Replace with two policies:
- Users can read their own profile (`user_id = auth.uid()`)
- Authenticated users can read limited fields via a new `profiles_public` view (id, display_name only) with `security_invoker=on`
- Base table SELECT restricted to own row + admin

### 3. Assets: Require Ownership for Unlinked Assets
INSERT/SELECT on assets allows any authenticated user to upload and read assets where `case_id IS NULL` with no ownership check.
**Fix**: Not changing now — this is intentional for shared global assets (tag presets, templates). Will note as accepted risk.

## UX Improvements

### 4. Touch Target + Mobile Polish
- Increase all clickable elements to minimum 44×44px on mobile (tabs, sidebar links, action buttons)
- Bottom nav buttons: increase `h-full` tap area and add `active:scale-95` feedback
- PatientDetail tab triggers: add `min-h-[44px]` on mobile

### 5. Swipe-to-Go-Back on PatientDetail (Mobile)
Add touch gesture support: swipe right from left edge navigates back. Uses pointer events — no library needed.

### 6. Global Loading Skeleton Component
Create a reusable `PageSkeleton` component used by the `Suspense` fallback that matches the layout (sidebar placeholder + content area) instead of centered "Loading..." text.

### 7. Sidebar Search — Global Patient Search
Move patient search from inside a sub-pane to the main sidebar header, always visible. Type-ahead results appear inline.

### 8. MoreDrawer: Duplicate "Clinical" Section Label
Lines 56 and 82 both say "Clinical" — the first should be "Navigation" or "General".

### 9. Notification INSERT Policy Fix
Current policy: `((auth.uid() = user_id) OR has_role(auth.uid(), 'admin'))` — this means users can only insert notifications for themselves. But the app creates notifications for OTHER users (appointment confirmations, etc.). 
**Fix**: Allow any authenticated user to insert notifications (the `user_id` is the recipient, not the sender). Add: `WITH CHECK (true)` for authenticated role, or use a service-level function.

## Bug Fixes

### 10. BottomNav Re-fetches on Every Route Change
Line 73: `useEffect` depends on `location.pathname` — re-queries counts on every navigation. Should only poll on mount + interval.

### 11. `case_requests` RLS Missing Staff Read Access
Customer agents and sales roles can view submitted cases in the UI, but the RLS policy only allows `user_id = auth.uid()` or admin. Staff who handle cases (customer_agent, sales, coordinator) cannot read other users' requests.
**Fix**: Add SELECT policy for customer_agent/sales/coordinator roles.

## Files to Modify

| File | Changes |
|---|---|
| Migration SQL | Drop duplicate storage policies; fix profiles SELECT; fix notification INSERT; add case_requests staff read |
| `src/components/MoreDrawer.tsx` | Fix duplicate "Clinical" label → "General" |
| `src/components/BottomNav.tsx` | Remove `location.pathname` from useEffect deps; use 30s polling instead |
| `src/App.tsx` | Improve `PageLoader` with skeleton layout |
| `src/components/ui/button.tsx` | Add `active:scale-[0.97]` for touch feedback globally |
| `src/pages/PatientDetail.tsx` | Ensure tab triggers have 44px min touch targets on mobile |

## Implementation Order
1. Security: Storage policy cleanup + profiles view (migration)
2. Security: Notification INSERT + case_requests staff read (migration)
3. MoreDrawer label fix + BottomNav polling fix
4. Touch target improvements + PageLoader skeleton
5. Button touch feedback

