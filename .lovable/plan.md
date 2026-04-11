

# Complete Clinical Suite Overhaul — Unified Workflow, RBAC & Mobile-Ready

## Summary

Restructure the clinical workflow from disconnected panels into a proper ledger-based findings system, fix the treatment plan → consent → procedure → billing pipeline, add role-based tab visibility on PatientDetail, and ensure mobile usability across the entire application.

## Current Issues

1. **Findings**: Save creates individual DB rows but no "ledger" view below chart; no ability to select findings when creating treatment plans
2. **Treatment Plans**: Not linked to specific findings via selection; no procedure preset integration
3. **Consent**: Works but comes before procedure execution (should come after plan finalization, before execution)
4. **Billing**: No "pending invoices from unbilled procedures" section for reception
5. **PatientDetail tabs**: All 11 tabs visible to all roles — no RBAC filtering
6. **Patient role**: PatientPortal exists but lacks proper Sidebar integration
7. **Mobile**: 11-tab bar overflows on small screens

## Changes

### 1. ClinicalFindingsPanel.tsx — Ledger Model
- After saving a finding, it appears as a row in a "findings ledger" below the chart
- Each ledger row shows: teeth badges, ICD-10 codes, severity, description, provider, timestamp
- Add checkbox column on each finding row for multi-select
- "Create Treatment Plan from Selected" button appears when ≥1 finding is selected
- Teeth from **all saved findings** highlighted in amber on the chart (existing findings overlay)
- Form stays open after save (reset fields, keep chart visible) for rapid entry

### 2. TreatmentPlanOptionsPanel.tsx — Finding-Linked Plans
- Accept `selectedFindingIds` prop from parent (passed when user clicks "Create Plan from Selected")
- Pre-populate tooth numbers from selected findings into procedure rows
- Add procedure preset dropdown (fetch from `presets` table where `type='fee'`) to auto-fill procedure name, code, fee, unit
- Show linked findings as badges on each plan option card
- Total = sum of (fee × units) per procedure row

### 3. Workflow Order in PatientDetail Procedures Tab
Reorder the 3-step workflow:
```
Step 1: Findings (chart + ledger with selection)
Step 2: Treatment Plans (from selected findings)
Step 3: Consent (only after plan finalized — show ConsentFormEditor inline)
Step 4: Procedure Execution (start/complete → billing)
```
Move ConsentFormEditor from separate "Consents" tab INTO the Procedures tab, positioned between Plans and Execution. Remove the standalone Consents tab (or keep as read-only archive).

### 4. ProcedureExecutionInline.tsx — Billing Pipeline
- Group procedures by treatment plan option name
- On "Complete" → auto-check for unbilled amount
- Add "Generate Invoice" button (visible to admin/receptionist/accounts) that navigates to `/billing/new` pre-filled with unbilled procedure items

### 5. PatientDetail.tsx — Role-Based Tab Visibility
```
Tab           | admin | doctor | coordinator | receptionist | patient
--------------|-------|--------|-------------|--------------|--------
Workbench     | ✓     | ✓      | ✓           | —            | —
Medical       | ✓     | ✓      | read        | —            | —
Dental        | ✓     | ✓      | read        | —            | —
Procedures    | ✓     | ✓      | read        | —            | read
Consents      | (merged into Procedures)
Assets        | ✓     | ✓      | ✓           | —            | tagged
Chat          | ✓     | ✓      | ✓           | —            | —
Tasks         | ✓     | ✓      | ✓           | —            | —
Production    | ✓     | —      | ✓           | —            | —
Timeline      | ✓     | ✓      | —           | —            | —
Billing       | ✓     | —      | read        | ✓            | read
```
Filter `TabsTrigger` rendering based on role. Receptionist sees only Billing tab for checked-in patients.

### 6. Sidebar.tsx — Patient Role Nav
For `isPatient` role, show only: Dashboard, Appointments, Messages, Notifications, Profile. Hide all admin/clinical/production/billing sections.

### 7. Mobile Responsiveness
- PatientDetail tabs: Convert 11-tab bar to horizontal scroll with visible overflow indicators on mobile
- Already uses `overflow-x-auto` — add `scroll-snap-type: x mandatory` for better swipe
- Bottom nav already exists for mobile — ensure it shows correct items per role

### 8. Preset Integration for Procedures
When adding procedure rows in TreatmentPlanOptionsPanel:
- Add a "Select Preset" dropdown that queries `presets` where `type='fee'`
- On select: auto-fill procedure_name, code (from description), fee (unit_price), units (1)
- User can still manually edit after preset selection

### 9. Billing Tab — Pending Invoice Section
Add a "Pending Procedures" section at top of Billing tab:
- Query `procedure_records` where `patient_id = X`, `status = 'completed'`, `billing_status = 'unbilled'`
- Show list with procedure name, fee, completion date
- "Create Invoice from Unbilled" button → navigates to billing/new with pre-filled items

## Files Modified

| File | Action |
|---|---|
| `src/components/ClinicalFindingsPanel.tsx` | Ledger model with checkboxes, finding highlighting on chart |
| `src/components/TreatmentPlanOptionsPanel.tsx` | Accept finding IDs, preset dropdown, finding badges |
| `src/components/ProcedureExecutionInline.tsx` | Group by plan, "Generate Invoice" button |
| `src/pages/PatientDetail.tsx` | Reorder workflow, merge consents, role-based tab filtering, pending billing section |
| `src/components/Sidebar.tsx` | Patient role nav filtering |
| `src/components/ConsentFormEditor.tsx` | Minor — no structural changes needed |

No database changes needed — all tables and columns already exist.

## Implementation Order

1. ClinicalFindingsPanel — ledger with checkboxes + finding highlight
2. TreatmentPlanOptionsPanel — finding linkage + preset dropdown  
3. PatientDetail — reorder workflow, merge consents into procedures tab, role-based tabs
4. ProcedureExecutionInline — generate invoice button
5. PatientDetail billing tab — pending unbilled section
6. Sidebar — patient role filtering

