

# Complete Data Seeding + Clinical Layout Rethink + Feature Polish

## Current Database State
- 6 patients, 1 admin user, 0 user_assignments, 1 profile
- 14 presets, 26 ICD-10 codes, 6 consent templates (with correct `{{placeholder}}` syntax)
- 3 findings, 4 treatment plan options, 10 procedures, 10 appointments
- 8 invoices, 5 receipts, 6 expenses, 6 clinical notes, 4 consents, 4 communications
- 6 production jobs, 26 stages, 3 shipments, 10 inventory items, 0 inventory transactions
- 6 tasks, 10 audit logs, 3 notification templates

---

## Part 1: Seed Dummy Data

### Clinical Presets
- **ICD-10 codes**: Add ~55 more across dental caries (K02.x), periodontal (K05.x), orthodontic (M26.x), TMJ (K07.6x), oral pathology (K13.x), pulpal (K04.x), trauma (S02.5x), developmental (K00.x)
- **Fee presets**: 15+ new — Crown-Zirconia ₹15000, Implant ₹25000, Bridge-3unit ₹24000, Partial Denture ₹8000, Ortho Bracket ₹1500, IOPA X-ray ₹200, CBCT ₹3000, Fluoride ₹500, Sealant ₹800, Veneer ₹12000, Inlay/Onlay ₹6000, Night Guard ₹3500, Surgical Extraction ₹2000, Bone Graft ₹8000, Gum Surgery ₹5000
- **Expense presets**: 10+ — Office supplies, Rent, Utilities, Staff salary, Insurance, Marketing, Software, Sterilization, Chair maintenance, Impression materials
- **Consent templates**: 3 more (Whitening, Extraction with Sedation, Crown/Bridge) with placeholders

### Clinical Data per Patient
- Clinical findings: Add 2-3 more per patient (~15 total) with ICD-10 codes and tooth numbers
- Treatment plan options: 1-2 more per patient with procedure arrays and fee estimates
- Procedure records: Ensure mix of planned/in-progress/completed/billed statuses
- Patient consents: 2-3 more linked to treatment options
- Appointments: 10+ more across dates/doctors, some checked-in

### Financial & Operational
- Expenses: 4+ more (total ~10)
- Inventory transactions: 5+ stock movements
- Communications: 4+ more messages
- Tasks: 4+ more across patients
- Audit logs: 5+ more
- Notification templates: 5+ for appointment_booked, procedure_completed, invoice_created, plan_approved, consent_signed

---

## Part 2: Clinical Workflow Layout Rethink

**Problem**: The Procedures tab stacks Findings → Plans → Consent → Execution vertically, creating a long scroll where the dental chart disappears. Teeth marked in findings are invisible when working on procedures.

**Solution**: Split-pane layout with sticky dental chart.

### Desktop Layout (≥768px)
```text
┌──────────────────────────────────────────────────────┐
│ Clinical Workflow                     [SOAP] [Full→] │
├───────────────────┬──────────────────────────────────┤
│                   │  ┌───────┬──────┬───────┬──────┐ │
│   DENTAL CHART    │  │ Find. │Plans │Consent│Exec. │ │
│   (sticky left)   │  ├───────┴──────┴───────┴──────┤ │
│                   │  │                              │ │
│   Color legend:   │  │   Active sub-tab content     │ │
│   🔵 Selected     │  │   scrolls independently      │ │
│   🟠 Has finding  │  │                              │ │
│   🟢 Completed    │  │                              │ │
│   🔴 In-progress  │  │                              │ │
│                   │  │                              │ │
│   Hover tooltip:  │  │                              │ │
│   Finding + ICD   │  │                              │ │
│   Procedure info  │  │                              │ │
└───────────────────┴──────────────────────────────────┘
```

- **Left (40%)**: Permanent + deciduous teeth with Shift+Click range selection, arch buttons. Sticky position — always visible.
- **Right (60%)**: 4 sub-tabs (Findings / Plans / Consent / Execution), each scrolls independently.
- **Tooth colors**: Blue = selected, Amber = finding recorded, Green = procedure completed, Red = in-progress.
- **Tooth tooltip on hover**: Shows finding description + ICD-10 code, or procedure name + status. Click jumps to that item.

### Mobile Layout (<768px)
- Chart becomes collapsible accordion (mini-row when collapsed).
- Sub-tabs scroll horizontally.
- Each section full-width.

### New Component: `ClinicalWorkflowPanel.tsx`
- Manages shared `selectedTeeth` state across all sub-tabs.
- Renders the split-pane with sticky chart.
- Findings sub-tab: ICD-10 picker + description + severity → Save Finding (resets form for next entry).
- Plans sub-tab: Findings ledger with checkboxes → Create Plan from selected → Preset-based fee auto-fill.
- Consent sub-tab: Template selector → placeholder replacement → edit/sign/print.
- Execution sub-tab: Start/Complete procedures → billing status.
- All lists in **descending order** (newest first).

### Partial Execution Support
Not all procedures need to be done at once. Each procedure can be independently started and completed. Pending procedures remain "active" in the execution list while completed ones show in notes. The dental chart updates tooth colors in real-time as procedures move through statuses.

---

## Part 3: Feature Polish

### A. PresetForms Category Filter
Add horizontal filter tabs: All / Clinical / Lab / Production / Expense. Filter by `category` field.

### B. BottomNav Role Filtering
- **Patient**: Home, Messages, Notifications, Profile
- **Receptionist**: Home, Appointments, Messages, More
- **Production**: Home, Production, Messages, More
- **Default** (current tabs) for others

### C. Mobile Scroll-Snap
Add `scroll-snap-align: start` to each PatientDetail TabsTrigger (already has container snap).

---

## Files

| File | Action |
|---|---|
| SQL inserts (via insert tool) | Seed all dummy data in batches |
| `src/components/ClinicalWorkflowPanel.tsx` | **Create** — Split-pane with shared chart + sub-tabs |
| `src/pages/PatientDetail.tsx` | Replace procedures tab with ClinicalWorkflowPanel |
| `src/components/ClinicalFindingsPanel.tsx` | Refactor: accept external teeth state, tooltip data |
| `src/components/TreatmentPlanOptionsPanel.tsx` | Accept teeth from parent |
| `src/components/ProcedureExecutionInline.tsx` | Tooth highlighting integration |
| `src/pages/PresetForms.tsx` | Category filter tabs |
| `src/components/BottomNav.tsx` | Role-based tab filtering |

## Implementation Order

1. Seed presets (ICD-10, fees, expenses, consent templates)
2. Seed clinical data (findings, plans, procedures, appointments, consents)
3. Seed financial + operational data
4. Create ClinicalWorkflowPanel (split-pane + sub-tabs + shared chart)
5. Integrate into PatientDetail
6. BottomNav role filtering
7. PresetForms category filter
8. Mobile polish

