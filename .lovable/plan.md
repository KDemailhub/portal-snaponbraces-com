

# Impersonation Fix + Clinical/Design/Production Module Hardening

## Root Cause: Why Impersonated Doctor Can't See Patients

When admin impersonates a doctor:
1. `useRole()` returns `isDoctor=true`, `isAdmin=false` — correct
2. **RLS still uses `auth.uid()` = admin's real ID** — so raw Supabase queries return all data (admin RLS passes)
3. But **client-side filtering** in `Layout.tsx` line 73-76 now checks `isAdmin` (false) and calls `checkAccess()` using the impersonated user's assignments
4. If that doctor user has no `user_assignments` rows → zero patients shown
5. `DoctorDashboard.tsx` queries `provider_id = user.id` where `user.id` is the admin's real ID, not the impersonated doctor's ID → zero appointments match

**Fix**: Create a centralized `useEffectiveUser()` hook that returns the correct user ID for queries. All components that filter by user ID must use it.

## Plan

### 1. Create `useEffectiveUser` hook
New file: `src/hooks/useEffectiveUser.tsx`
- Returns `{ effectiveUserId, effectiveRole, isImpersonating, realUserId }`
- When impersonating: `effectiveUserId = impersonatedUserId`
- When not: `effectiveUserId = user.id`
- Single source of truth — replaces scattered `user.id` references

### 2. Fix Layout.tsx Patient Filtering for Impersonation
- Import `useImpersonation`, pass `effectiveUserId` to `getUserAssignments` and `checkAccess`
- When impersonating a doctor, the sidebar correctly shows only that doctor's assigned patients

### 3. Fix DoctorDashboard.tsx
- Use `effectiveUserId` for `provider_id` filter on appointments and procedures
- Ensures waiting room shows the impersonated doctor's appointments, not admin's

### 4. Fix ClinicalFindingsPanel + ProcedureExecutionInline + TreatmentPlanOptionsPanel
- Use `effectiveUserId` when setting `provider_id` on new records
- This ensures findings/procedures are attributed to the correct provider during impersonation

### 5. Clinical Module Improvements
- **Treatment plan options**: Add ability to un-finalize a plan (admin/provider only) with audit log + notification
- **Consent form ↔ Procedure link**: Show linked procedure name on consent cards
- **Procedure ↔ Finding link**: Show linked finding description on procedure cards for traceability
- **Clinical summary card**: Add a read-only summary at the top of the Clinical tab showing: total findings count, planned/in-progress/completed procedure counts, pending consents

### 6. Design Module (Workbench) Improvements
- **Phase status badges**: Show visual status (active/completed/archived) on phase accordion headers
- **Plan version history**: Show edit history count badge on each plan card
- **Quick-add section buttons**: Add floating "+" buttons for common section types (Image, IPR, Movement Chart)

### 7. Production Module Improvements
- **Job ↔ Patient link badge**: Clickable patient name badge on production job cards that navigates to PatientDetail
- **Stage time tracking**: Show elapsed time in current stage on pipeline cards
- **Overdue highlight**: Red border on jobs past their `expected_ship_date`

## Files to Create/Modify

| File | Action |
|---|---|
| `src/hooks/useEffectiveUser.tsx` | New: centralized effective user ID hook |
| `src/components/Layout.tsx` | Use effectiveUserId for assignments + checkAccess |
| `src/pages/DoctorDashboard.tsx` | Use effectiveUserId for provider queries |
| `src/components/ClinicalFindingsPanel.tsx` | Use effectiveUserId for provider_id |
| `src/components/ProcedureExecutionInline.tsx` | Use effectiveUserId for provider_id |
| `src/components/TreatmentPlanOptionsPanel.tsx` | Use effectiveUserId + add un-finalize, clinical summary |
| `src/components/ClinicalWorkflowPanel.tsx` | Add clinical summary card at top |
| `src/pages/ProductionDashboard.tsx` | Add overdue highlight + elapsed time |
| `src/pages/ProductionPipeline.tsx` | Add stage time display |
| `src/components/SOAPNoteEditor.tsx` | Use effectiveUserId for provider_id |
| `src/pages/AppointmentCalendar.tsx` | Use effectiveUserId for waiting room filter |

## Implementation Order
1. Create `useEffectiveUser` hook
2. Fix Layout + DoctorDashboard impersonation queries
3. Fix all clinical components (findings, procedures, plans, SOAP)
4. Clinical summary card + un-finalize plan
5. Design module polish (phase badges, plan history)
6. Production module polish (overdue, elapsed time)

