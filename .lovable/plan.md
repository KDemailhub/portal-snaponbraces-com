

# Clinical Workflow Overhaul — Findings → Treatment Plans → Procedures → Billing

## Summary

Transform the disconnected clinical modules (SOAP notes, procedures, consents, appointments) into a **cohesive clinical workflow** centered on the Patient Detail page. The current system has clinical components but they're siloed — findings don't link to treatment plans, treatment plans don't link to procedures, completed procedures don't auto-generate billable items, and there's no audit trail with edit history.

## What Changes

### Database Changes (Migration)

**New tables:**

1. `clinical_findings` — The missing link between examination and treatment planning
   - `id`, `patient_id`, `provider_id`, `tooth_numbers[]`, `finding_description`, `icd10_codes jsonb`, `severity` (mild/moderate/severe), `status` (active/resolved), `clinical_note_id` (links to SOAP note), `attachments jsonb`, `created_at`, `created_by`, `updated_at`, `updated_by`

2. `treatment_plan_options` — Multiple plan alternatives per finding group  
   - `id`, `patient_id`, `finding_ids jsonb` (array of finding IDs), `option_name`, `description`, `procedures jsonb` (array: procedure_name, code, tooth_numbers, fee, units), `total_estimate`, `status` (proposed/accepted/rejected/finalized), `finalized_at`, `finalized_by`, `created_at`, `created_by`, `updated_at`, `updated_by`

3. `edit_history` — Universal edit log for immutability tracking
   - `id`, `entity_type` (finding/procedure/note/plan_option/consent/appointment), `entity_id`, `field_name`, `old_value text`, `new_value text`, `edited_by`, `edited_at`

**Alter existing tables:**
- `procedure_records` — Add `finding_id uuid`, `treatment_option_id uuid`, `billing_status` (unbilled/billed/waived), `completed_by uuid`, `completed_at timestamptz`
- `patient_consents` — Add `treatment_option_id uuid`, `editable_html text` (user-editable version before finalize)
- `appointments` — Add `treatment_option_id uuid`, `procedure_ids jsonb`, `provider_name text` (denormalized for display)

**RLS:** All new tables get `can_access_patient` + admin full access policies, plus edit_history readable by admin/doctor.

### UI Components (New)

1. **`ClinicalFindingsPanel`** — Embedded in PatientDetail Procedures tab
   - Dental chart (ToothChartSelector) for selecting teeth
   - ICD-10 live search picker for each finding
   - Multiple findings per examination session
   - Each finding shows: teeth involved, ICD-10 codes, description, severity badge
   - "Create Treatment Plan" button activates when findings exist

2. **`TreatmentPlanOptionsPanel`** — Follows findings in the workflow
   - Create multiple plan options for a group of findings
   - Each option: list of procedures with codes, tooth numbers, units, per-unit fee, total
   - Side-by-side comparison view of options with total estimates
   - Patient/doctor can accept one option → status becomes "finalized", others become "rejected"
   - Finalized plan auto-populates `procedure_records` with status "planned"

3. **`ProcedureExecutionInline`** — Replace the current "Manage Procedures" redirect
   - Show procedures grouped by treatment plan option
   - Each procedure: dental chart site marking (color-coded by status), start/complete buttons
   - On completion: capture provider, timestamp, notes, mark billing_status = "unbilled"
   - Unbilled completed procedures surface in Billing tab as "Pending Invoice" chip

4. **`EditHistoryPopover`** — Small popover triggered by "edited" badge
   - Shows chronological list of edits for any entity
   - Each entry: field changed, old→new value, who, when (DD/MM/YYYY HH:mm)

5. **`ConsentFormEditor`** — Replace current simple generate/sign flow
   - After treatment plan is finalized, select consent template
   - Auto-populate with treatment plan procedures, tooth numbers, patient data
   - Rich text editable area for doctor/staff modifications
   - Save as draft → Print → Mark signed (saves as finalized, non-editable)

### UI Changes (Existing Files)

1. **`PatientDetail.tsx`** — Major restructure of Procedures tab
   - Replace current "Manage Procedures" button with inline 3-step workflow:
     ```
     Step 1: Findings (dental chart + ICD-10) 
     Step 2: Treatment Plan Options (create/compare/finalize)
     Step 3: Procedure Execution (site marking, completion, billing status)
     ```
   - Consents tab: integrate with treatment plan options
   - Billing tab: show "Pending Invoice" section for unbilled completed procedures
   - All entries show creator name + timestamp; edited entries show "edited" badge linking to EditHistoryPopover

2. **`AppointmentCalendar.tsx`** — Add month view, link to treatment plans
   - Add month view toggle (day/week/month)
   - When creating appointment: optional treatment plan option selector + procedure selector
   - Show linked treatment plan badge on appointment cards
   - Relational chips: patient name → opens patient preview, procedure → opens procedure detail

3. **`Sidebar.tsx`** — Add Finance Dashboard link
   - Add `{ to: '/finance', icon: BarChart3, label: 'Finance Dashboard', show: isAdmin || isAccounts || isCoordinator }` to a Finance section

4. **`ProcedureExecution.tsx`** — Enhance for standalone use
   - Add tooth chart for site marking per procedure
   - Add finding linkage
   - Show "edited" indicators with edit history

5. **`SOAPNoteEditor.tsx`** — Add "Save as Findings" button
   - After completing SOAP note, option to extract findings from assessment into `clinical_findings` table
   - Auto-link clinical_note_id

6. **`ConsentForms.tsx`** (standalone page) — Add treatment plan template linking

### Relational Navigation Enhancements

- **Invoice cards**: Show relational chips for linked procedures and treatment plan option
- **Procedure cards**: Show chips for linked finding (ICD-10 code), treatment plan, appointment
- **Finding cards**: Show chips for linked SOAP note, resulting treatment plans
- **Consent cards**: Show chips for linked treatment plan and procedures
- **Appointment cards**: Show chips for patient, linked treatment plan, procedures
- **All edit events**: "edited" badge → EditHistoryPopover showing full change log

### Appointment Month View

Add a calendar grid month view alongside existing day/week views showing appointment counts per day with click-to-drill-down.

### Billing Integration

- Completed procedures with `billing_status = 'unbilled'` surface in PatientDetail Billing tab
- "Generate Invoice" button pre-fills invoice items from unbilled procedures
- On invoice creation, mark procedures as `billing_status = 'billed'`
- Reception role can see pending billable amounts per patient

### RBAC Updates

```
Module                  | admin | doctor | coordinator | receptionist
------------------------|-------|--------|-------------|-------------
Clinical Findings       | full  | own    | read        | —
Treatment Plan Options  | full  | own    | read        | summary
Procedure Execution     | full  | own    | read        | —  
Edit History            | full  | own    | —           | —
Consent Editor          | full  | own    | read        | print
Appointment (month)     | full  | own    | full        | full
Pending Billing         | full  | —      | read        | view
```

### Audit & Immutability

- Every create/update on findings, procedures, notes, consents, plan options triggers an INSERT into `edit_history`
- Only admin can DELETE any clinical entity
- Doctor can edit own entries; edits are logged, never destructive
- "edited" visual indicator on any modified entry, clickable to see change log

## Files Modified/Created

| File | Action |
|---|---|
| Migration SQL | New tables + ALTER existing |
| `src/components/ClinicalFindingsPanel.tsx` | **Create** |
| `src/components/TreatmentPlanOptionsPanel.tsx` | **Create** |
| `src/components/ProcedureExecutionInline.tsx` | **Create** |
| `src/components/EditHistoryPopover.tsx` | **Create** |
| `src/components/ConsentFormEditor.tsx` | **Create** |
| `src/pages/PatientDetail.tsx` | Major Procedures/Consents/Billing tab rework |
| `src/pages/AppointmentCalendar.tsx` | Add month view + treatment plan linking |
| `src/components/Sidebar.tsx` | Add Finance Dashboard link |
| `src/components/SOAPNoteEditor.tsx` | Add "Save as Findings" button |
| `src/pages/ProcedureExecution.tsx` | Enhance with tooth chart + finding links |
| `src/pages/ConsentForms.tsx` | Treatment plan template linking |
| `src/components/RelationalPreviewDrawer.tsx` | Add finding/treatment_option entity types |
| `src/hooks/useRelationalNav.tsx` | Add new entity types |

## Implementation Order

1. Database migration (new tables + ALTER + RLS + edit_history)
2. ClinicalFindingsPanel + TreatmentPlanOptionsPanel components
3. ProcedureExecutionInline + EditHistoryPopover
4. PatientDetail.tsx Procedures tab rework (3-step workflow)
5. ConsentFormEditor + Consents tab integration
6. Billing tab pending invoice integration
7. AppointmentCalendar month view + treatment plan linking
8. Sidebar Finance Dashboard link
9. SOAPNoteEditor findings extraction
10. Relational navigation additions

