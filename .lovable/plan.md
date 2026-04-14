

# Clinical Flickering Fix + Live Search + Patient Navigation + Module Polish

## Problems Found

### 1. Flickering in Clinical Workflow Panel
The `ClinicalWorkflowPanel` sub-tabs (Findings, Plans, Execution) flicker because:
- `ClinicalFindingsPanel` sets `loading=true` on mount, causing a flash each time the tab switches
- `loadProcedures()` and `loadConsents()` in `ClinicalWorkflowPanel` both call `setProcedures(data || [])` which resets data on every effect run, triggering re-renders of the dental chart's `toothInfoMap`
- Each sub-panel independently fetches data on mount with no caching — switching tabs triggers full re-fetches
- **Fix**: Add `useRef` flags to prevent loading flicker on re-mount, use `useCallback` for stable references, and only show skeleton on initial load (not subsequent loads)

### 2. No patient navigation from appointment cards
Clicking a patient name in the appointment calendar does nothing. Doctors cannot navigate to patient records from appointments.
- **Fix**: Make patient names clickable links to `/patient/:id` across the calendar

### 3. No live search dropdown in appointment creation
Patient and doctor selects in the "New Appointment" dialog use a static `<Select>` dropdown — no search/filter. With many patients this is unusable.
- **Fix**: Replace with a searchable combobox (Input + filtered dropdown) for patient and doctor selection in appointment creation dialog, check-in dialog, and anywhere else requiring entity selection

### 4. Doctor cannot search patients
No patient search on Doctor Dashboard or in the clinical module header.
- **Fix**: Add a patient search bar to `DoctorDashboard` that searches accessible patients and navigates to their record

### 5. No appointment creation from patient context
Doctors need to set appointments from within the patient view (Appointments sub-tab), auto-populating patient details.
- **Fix**: Add a "New Appointment" button in the PatientDetail Appointments tab that pre-fills the patient

## Plan

### Step 1: Fix Clinical Flickering
**Files**: `ClinicalFindingsPanel.tsx`, `TreatmentPlanOptionsPanel.tsx`, `ProcedureExecutionInline.tsx`, `ClinicalWorkflowPanel.tsx`
- Add `initialLoadDone` ref to each panel — only show loading skeleton on first load
- Use `useCallback` for data load functions to prevent re-creation
- In `ClinicalWorkflowPanel`, memoize `loadProcedures` and `loadConsents` with `useCallback`
- Keep data in state during re-fetches (don't reset to empty array before fetch completes)

### Step 2: Searchable Patient/Doctor Combobox
**Files**: `AppointmentCalendar.tsx`
- Replace `<Select>` for patient with a filterable input + dropdown:
  - Input field with `onChange` filtering the patient list
  - Dropdown shows filtered results (max 20)
  - Click to select, shows selected patient name
- Same pattern for doctor dropdown
- Apply to both "New Appointment" and "Check-In" dialogs

### Step 3: Patient Navigation from Appointments
**Files**: `AppointmentCalendar.tsx`, `DoctorDashboard.tsx`
- Make patient names in calendar cards clickable → `navigate(/patient/:id)`
- In the Today's Appointments list, patient name links to patient detail
- In Doctor Dashboard, patient names in waiting room and schedule link to patient detail

### Step 4: Doctor Patient Search
**Files**: `DoctorDashboard.tsx`
- Add a search bar at the top of DoctorDashboard
- Queries `patients` table filtered by `can_access_patient` (RLS handles this)
- Shows dropdown with matching patients → click navigates to `/patient/:id`

### Step 5: Appointment from Patient Detail
**Files**: `PatientDetail.tsx`
- In the Appointments sub-tab (`PatientAppointmentsTab`), add "New Appointment" button
- Opens a simplified dialog pre-filled with `patientId` and `patientName`
- Doctor and date/time/type fields only — no patient picker needed

### Step 6: Apply Searchable Pattern Across Modules
**Files**: `Billing.tsx`, `BillingList.tsx`, `ExpensesList.tsx`, `ReceiptsList.tsx`
- Ensure all patient/entity dropdowns that could have many items use the searchable combobox pattern
- Verify invoice creation patient picker is searchable

## Files to Modify

| File | Action |
|---|---|
| `src/components/ClinicalFindingsPanel.tsx` | Fix flickering: initial load flag, stable callbacks |
| `src/components/TreatmentPlanOptionsPanel.tsx` | Fix flickering: same pattern |
| `src/components/ProcedureExecutionInline.tsx` | Fix flickering: same pattern |
| `src/components/ClinicalWorkflowPanel.tsx` | Memoize data loaders, prevent chart re-render flash |
| `src/pages/AppointmentCalendar.tsx` | Searchable patient/doctor combobox, clickable patient names |
| `src/pages/DoctorDashboard.tsx` | Patient search bar, clickable patient names |
| `src/pages/PatientDetail.tsx` | Add appointment creation from Appointments tab |
| `src/pages/Billing.tsx` | Verify searchable patient picker |

## Implementation Order
1. Fix clinical flickering (all 4 files)
2. Searchable combobox in AppointmentCalendar
3. Patient navigation links in calendar + doctor dashboard
4. Doctor patient search on dashboard
5. Appointment creation from PatientDetail
6. Verify billing module searchable pickers

