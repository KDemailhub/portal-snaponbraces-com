

# Clinical Loading Bugs + Profiles RLS Fix + Badge Warning

## Critical Problem: Profiles RLS Breaking All Name Lookups

The migration we ran earlier restricted `profiles` SELECT to `user_id = auth.uid()` (own row) or admin. This **silently breaks** 20+ components for non-admin users — they can no longer look up other users' display names. Every clinical panel, communication hub, billing page, and team reference shows "Unknown" instead of names.

**Root cause**: We created `profiles_public` view but never updated the code to use it.

**Fix**: Replace all `supabase.from('profiles').select('user_id, display_name')` lookups (where querying OTHER users) with `supabase.from('profiles_public').select('user_id, display_name')`. Keep `profiles` for own-profile queries (settings, auth check) and admin-only pages (TeamManagement, CRMHub).

## Loading State Bugs (Session replay confirms)

1. **ProcedureExecutionInline** (line 50): `loading` starts `true` — causes flash/skeleton every tab switch
2. **TreatmentPlanOptionsPanel** (line 68): Same issue — `loading` starts `true`
3. **ClinicalFindingsPanel** (line 352): Shows "Loading findings..." animation repeatedly (confirmed in session replay — 7 pulses in quick succession)

**Fix**: Initialize `loading = false` in ProcedureExecutionInline and TreatmentPlanOptionsPanel. The `initialLoadDone` ref pattern already handles showing skeleton only on first load.

## Badge Ref Warning (Console Error)

Console shows "Function components cannot be given refs" for Badge in SubmittedCases. Badge component doesn't use `forwardRef`.

**Fix**: Add `React.forwardRef` to Badge component.

## Files to Modify

| File | Change |
|---|---|
| `src/components/ui/badge.tsx` | Add `forwardRef` |
| `src/components/ClinicalFindingsPanel.tsx` | `profiles` → `profiles_public` |
| `src/components/ProcedureExecutionInline.tsx` | `loading = false` + `profiles` → `profiles_public` |
| `src/components/TreatmentPlanOptionsPanel.tsx` | `loading = false` + `profiles` → `profiles_public` (for creator names) |
| `src/components/CommunicationHub.tsx` | `profiles` → `profiles_public` (2 queries) |
| `src/components/EditHistoryPopover.tsx` | `profiles` → `profiles_public` |
| `src/pages/PatientDetail.tsx` | `profiles` → `profiles_public` (remark author lookups) |
| `src/pages/PatientPortal.tsx` | `profiles` → `profiles_public` (provider list) |
| `src/pages/AppointmentCalendar.tsx` | `profiles` → `profiles_public` |
| `src/pages/ClinicalNotes.tsx` | `profiles` → `profiles_public` |
| `src/pages/ProductionPipeline.tsx` | `profiles` → `profiles_public` (own name lookup — keep `profiles`) |
| `src/pages/Messages.tsx` | `profiles` → `profiles_public` |
| `src/lib/assignee-options.ts` | `profiles` → `profiles_public` (or keep `profiles` since admin-only context) |
| `src/pages/Billing.tsx` | `profiles` → `profiles_public` for email lookups (needs email added to view or use own-row query) |

**Note on Billing.tsx**: It queries `profiles` for `email` field. The `profiles_public` view only exposes `user_id, display_name`. For email lookups tied to billing, we'll keep those as-is since billing is admin/accounts-only.

## Implementation Order
1. Fix Badge `forwardRef` (eliminates console error)
2. Fix loading states in ProcedureExecutionInline + TreatmentPlanOptionsPanel
3. Bulk replace `profiles` → `profiles_public` across all non-admin name-lookup queries
4. Keep `profiles` table queries for: own-profile (Auth.tsx, ProductionPipeline own name), admin pages (TeamManagement, CRMHub), and email-field lookups (Billing)

