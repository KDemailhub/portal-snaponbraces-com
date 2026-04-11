

# Clinical Workflow Enhancement — Deciduous Charts, Patient Portal, Check-in & UX Fixes

## Summary

Address all identified gaps: deciduous teeth in findings, consent generation fix, patient role access, reception check-in workflow, shift-click range selection on dental charts, back navigation, and preset editability for fees across modules.

## Database Changes (Migration)

1. **Add `checked_in_at`, `checked_in_by` columns to `appointments`** — Enables reception check-in flow; doctor sees "checked in" badge
2. **Add `patient` to `app_role` enum** — New role for patient portal access
3. **Add RLS policies for patient role** — Read-only on own `patients`, `appointments`, `treatment_plan_options`, `patient_consents`, `procedure_records`, `assets` (where tagged for patient), `clinical_findings` (own)

## UI Component Changes

### 1. `ClinicalFindingsPanel.tsx` — Major Enhancement
- Add deciduous teeth rows (`55-65`, `85-75`) with toggle for permanent/deciduous/mixed view
- Implement **Shift+Click range selection** across all tooth rows (track `lastClickedTooth`, on shift+click select range between last and current in same arch)
- Add **"Full Upper Arch" / "Full Lower Arch"** quick-select buttons
- Change save flow: after selecting teeth + ICD-10 codes + description → click "Save Finding" to persist that single finding, then form resets for next finding entry (not batch save)
- Show teeth from existing findings as **highlighted** (different color) in the chart so procedures panel can visually identify them

### 2. `ToothChartSelector.tsx` — Shared Enhancement
- Already has deciduous arrays — ensure the toggle (permanent/deciduous/mixed) is exposed and consistent
- Add Shift+Click range selection logic (shared with ClinicalFindingsPanel)
- Add full-arch selection buttons

### 3. `ProcedureExecutionInline.tsx` — Enhancement
- Show mini tooth chart with finding-linked teeth **highlighted in amber/orange** for quick visual recognition
- Each procedure card shows its linked finding's teeth pre-highlighted

### 4. `ConsentFormEditor.tsx` — Fix & Enhance
- **Fix**: Consent generation currently fails silently — ensure `template_id` is valid UUID and `generated_html` is non-null
- Add ability to edit consent template placeholders inline (show placeholder list: `{{patient_name}}`, `{{doctor_name}}`, `{{date}}`, `{{tooth_numbers}}`, `{{procedure}}`, etc.)
- Make the editable HTML area a proper contentEditable div instead of textarea for better formatting

### 5. `ConsentForms.tsx` (standalone page) — Enhancement
- Allow editing consent template presets with placeholder documentation
- Show placeholder chips that users can insert into template body

### 6. New: `PatientPortal.tsx` — Patient Role Dashboard
- Read-only view of: appointments (upcoming + history), treatment plans (finalized), consents (signed), tagged assets, procedure history
- No editing capability — view and download only
- Route: reuse `/` index routing for `patient` role → `PatientPortal`

### 7. `AppointmentCalendar.tsx` — Check-in & Back Navigation
- Add **"Check In"** button on each scheduled/confirmed appointment (visible to receptionist/admin)
- On check-in: updates `checked_in_at = now()`, `checked_in_by = current_user`, status → `checked_in`
- Doctor view: appointments show "✓ Checked In" badge with timestamp
- Add `checked_in` to STATUSES array and STATUS_COLORS

### 8. `PresetForms.tsx` — Fee Presets for Clinical Module
- Ensure fee presets (unit_price, unit, tax_rate) are editable and visible for clinical, design, and production modules
- Add category filter: Clinical / Design / Production / Lab

### 9. Back Navigation — Global
- Add `ArrowLeft` back button to: `ProcedureExecution.tsx`, `ClinicalNotes.tsx`, standalone pages navigated from PatientDetail
- Use `useNavigate(-1)` with fallback to parent route

### 10. `Index.tsx` — Patient Role Routing
- Add `isPatient` check → render `PatientPortal` component

### 11. `Sidebar.tsx` — Patient Role Links
- For patient role: show only Dashboard, Appointments, Messages, Notifications, Profile
- Hide all admin/clinical/production links

## RBAC Matrix Update

```
Module                  | patient
------------------------|--------
Own appointments        | read
Own treatment plans     | read
Own consents            | read
Own procedures          | read
Own tagged assets       | read
Messages (own threads)  | read
Profile                 | full
```

## Files Modified/Created

| File | Action |
|---|---|
| Migration SQL | New columns on appointments, patient role RLS |
| `src/components/ClinicalFindingsPanel.tsx` | Deciduous teeth, shift-click, arch buttons, save-per-finding |
| `src/components/ToothChartSelector.tsx` | Shift-click range, arch buttons consistency |
| `src/components/ProcedureExecutionInline.tsx` | Finding-teeth highlighting |
| `src/components/ConsentFormEditor.tsx` | Fix generation, placeholder editing |
| `src/pages/ConsentForms.tsx` | Template placeholder management |
| `src/pages/PatientPortal.tsx` | **Create** — Patient role dashboard |
| `src/pages/AppointmentCalendar.tsx` | Check-in flow, checked_in status |
| `src/pages/Index.tsx` | Patient role routing |
| `src/pages/ProcedureExecution.tsx` | Back button |
| `src/pages/ClinicalNotes.tsx` | Back button |
| `src/components/Sidebar.tsx` | Patient role nav, clinical notes link |
| `src/pages/PresetForms.tsx` | Fee preset category filter |
| `src/hooks/useRole.tsx` | Add `isPatient` |
| `src/App.tsx` | Patient portal route access |

## Implementation Order

1. Database migration (appointments check-in columns, patient role RLS)
2. ClinicalFindingsPanel deciduous + shift-click + save-per-finding
3. ToothChartSelector shift-click + arch buttons
4. ProcedureExecutionInline finding highlighting
5. ConsentFormEditor fix + placeholder editing
6. AppointmentCalendar check-in flow
7. PatientPortal + routing + Sidebar
8. Back navigation on standalone pages
9. PresetForms category filter

