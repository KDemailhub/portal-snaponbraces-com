

# Doctor Module Separation + Check-in Visibility + Full Review

## Problems Found

### 1. Doctor sees Workbench tab (design module) in PatientDetail
Line 769-773: Workbench tab shows for `isDoctor`. The workbench contains treatment phases, plan editor access, and design-related features. Doctors should have a **clinical-focused view** instead: Medical, Dental, Procedures, Assets, Chart, Tasks, Timeline, Appointments.

### 2. Doctor cannot see checked-in patients
After receptionist checks in a patient, the doctor gets a notification but has no dedicated "Waiting Room" or queue view. The appointment calendar shows `✓ Checked In` but there's no prominent, at-a-glance "patients waiting" panel for doctors.

### 3. Doctor's home page is ClientDashboard
`Index.tsx` line 54-57: `isClient` includes `doctor`, so doctors land on `ClientDashboard` which is a case-listing view. Doctors need a clinical home showing: today's appointments, checked-in patients (waiting room), recent procedures, and action items.

### 4. PatientDetail tab visibility needs tightening
Current tab matrix for doctors includes `workbench`, `communication (chat)` — workbench is a design module and chat is design-scoped. Doctors should get: Medical, Dental, Procedures, Assets, Tasks, Timeline, Appointments (patient-specific), but NOT workbench or production.

## Plan

### 1. Create Doctor Dashboard (`src/pages/DoctorDashboard.tsx`)
A clinical home page for doctors showing:
- **Waiting Room card**: Real-time list of today's appointments with `status = 'checked_in'`, showing patient name, check-in time, room, and a "Start Consultation" button that sets status to `in_progress` and navigates to the patient
- **Today's Schedule**: All of today's appointments for the logged-in doctor
- **Recent Procedures**: Last 5 procedures completed by this doctor
- **Action Items**: Unsigned consents, pending task count
- Uses realtime subscription on `appointments` table for live waiting room updates

### 2. Update `Index.tsx` — Route doctors to DoctorDashboard
Move `isDoctor` check **before** the `isClient` check so doctors get their own dashboard instead of ClientDashboard.

### 3. Refactor PatientDetail tabs for doctor role
Replace the tab visibility matrix so doctors see:
- **Medical** (medical history) ✓ already exists
- **Dental** (dental history) ✓ already exists  
- **Clinical** (ClinicalWorkflowPanel — findings, chart, procedures) — rename from "Procedures"
- **Assets** ✓ already exists
- **Tasks** ✓ already exists
- **Timeline** ✓ already exists
- **Billing** — read-only view of invoices
- **Appointments** — new sub-tab showing this patient's appointments with check-in status

Remove from doctor view:
- **Workbench** (design module — phases, plans, plan editor)
- **Production** (already hidden)
- **Chat** (design-scoped communication hub)

### 4. Add "Patient Appointments" sub-tab in PatientDetail
New tab for doctors showing appointments filtered to the current patient, with status badges and ability to mark `in_progress` / `completed`.

### 5. Appointment Calendar — Doctor-specific enhancements
- Add a prominent **"Waiting Room" section** at the top when `isDoctor`, showing only `checked_in` appointments for today assigned to this doctor
- Each card shows: patient name, check-in time, room, type, and "Start" button
- "Start" sets `in_progress` and navigates to `/patient/:patientId`

### 6. Minor improvements discovered
- Sidebar: doctor should see `Appointments` and `Clinical Notes` links (already present), but NOT `Global Assets` (design module) — update line 75 to exclude `isDentist`
- `activeTab` default: for doctors, default to `'medical'` instead of `'workbench'`

## Files to Modify

| File | Action |
|---|---|
| `src/pages/DoctorDashboard.tsx` | New: clinical home with waiting room, today's schedule, recent procedures |
| `src/pages/Index.tsx` | Route doctors to DoctorDashboard before isClient check |
| `src/pages/PatientDetail.tsx` | Restructure tab visibility for doctors; add patient appointments tab; change default tab |
| `src/pages/AppointmentCalendar.tsx` | Add waiting room section for doctors at top |
| `src/components/Sidebar.tsx` | Hide Global Assets from doctors |
| `src/App.tsx` | Import DoctorDashboard |

## Implementation Order
1. Create DoctorDashboard with waiting room + today's schedule
2. Update Index.tsx routing for doctors
3. Refactor PatientDetail tabs for doctor role
4. Add waiting room section in AppointmentCalendar
5. Sidebar adjustments

