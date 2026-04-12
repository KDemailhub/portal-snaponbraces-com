

# Clinical Workflow Quadrant Layout + Consent Fix + Test Users Seeding

## Summary

Redesign the clinical workflow panel from the current side-by-side (chart left / tabs right) layout into a **4-quadrant layout** that keeps dental chart and findings visible together, with treatment plans and execution below. Fix consent form generation. Seed 6 test users with different roles for impersonation testing.

## Current Problems

1. **Layout**: Chart is separate from findings — user loses context when switching tabs. Treatment plans and execution are hidden behind sub-tabs, making the workflow feel disconnected.
2. **Consent forms**: The `Select` component gives a ref warning, and generation works but the UI flow is buried in a sub-tab.
3. **No test users**: Only 1 admin user exists — can't test impersonation or RBAC.
4. **Cluttered feel**: Everything stacked in sub-tabs creates confusion about clinical workflow progression.

## New Layout: 4-Quadrant Design

### Desktop (≥768px)
```text
┌──────────────────────────┬──────────────────────────┐
│  DENTAL CHART            │  FINDINGS                │
│  Palmer notation         │  Add finding form         │
│  Color-coded teeth       │  Findings ledger          │
│  Hover = tooltip ledger  │  (scrollable, descending) │
│  Legend at bottom        │  Select → Create Plan     │
├──────────────────────────┼──────────────────────────┤
│  TREATMENT PLANS         │  EXECUTION & HISTORY     │
│  Plan cards with status  │  Start/Complete buttons   │
│  Finalize action         │  Completed ledger (desc)  │
│  Consent button (inline) │  Generate Invoice button  │
│  Fee totals              │  Unbilled summary         │
└──────────────────────────┴──────────────────────────┘
```

- Each quadrant scrolls independently with `max-h-[45vh] overflow-y-auto`
- Dental chart is always visible — teeth update colors in real-time
- Hover on any tooth shows finding + procedure tooltip
- Findings selected → "Create Plan" appears → scrolls to Treatment Plans quadrant

### Mobile (<768px)
- Single column: Chart (collapsible) → Findings → Plans → Execution
- Each section as collapsible accordion

## Changes

### 1. `ClinicalWorkflowPanel.tsx` — Complete Rewrite
- Remove Tabs-based sub-navigation
- Implement 4-quadrant CSS grid: `grid-cols-2 grid-rows-2` on desktop, `grid-cols-1` on mobile
- Top-left: Dental chart with tooltip hover showing per-tooth finding/procedure ledger
- Top-right: ClinicalFindingsPanel (inline, no card wrapper)
- Bottom-left: TreatmentPlanOptionsPanel + inline consent generation button
- Bottom-right: ProcedureExecutionInline + historical completed ledger
- Consent form moved to a dialog/sheet triggered from treatment plan card after finalization

### 2. `ConsentFormEditor.tsx` — Fix ref warning + improve UX
- The `Select` component ref warning is harmless but fix by ensuring no ref is passed to the functional `Select` component
- Move consent generation trigger into treatment plan cards: "Generate Consent" button appears on finalized plans
- Keep consent list as a collapsible section within the plans quadrant

### 3. Seed Test Users (via create-user edge function or insert)
Create 6 users with roles:
- **Dr. Priya Sharma** — `doctor` role
- **Neha Coordinator** — `coordinator` role  
- **Ravi Reception** — `receptionist` role
- **Amit Accounts** — `accounts` role
- **Suresh Production** — `production` role
- **Deepa Designer** — `designer` role

Each gets a profile with display_name, email, and appropriate `user_roles` entry. Add `user_assignments` linking doctor to clinic, receptionist to clinic, etc.

### 4. Dental Chart Improvements
- Ensure Palmer notation is clear with midline separator
- Add deciduous toggle (already exists in findings, replicate in main chart)
- Tooth colors: Amber=finding, Red=in-progress, Green=completed, Blue=selected
- Hover tooltip shows scrollable ledger of all findings + procedures for that tooth

### 5. Findings → Plan Flow
- After saving a finding, form resets but stays open for rapid entry
- Selected findings checkboxes → "Create Plan" scrolls viewport to Plans quadrant
- Each finding in treatment plan shows as linked badge

### 6. Execution Descending Ledger
- Completed procedures always visible in descending order
- Pending/in-progress procedures shown at top with action buttons
- Each completed entry shows: procedure name, teeth, notes, completion date, provider

## Files Modified

| File | Action |
|---|---|
| `src/components/ClinicalWorkflowPanel.tsx` | Rewrite to 4-quadrant grid layout |
| `src/components/ConsentFormEditor.tsx` | Fix ref warning, improve trigger UX |
| `src/components/ClinicalFindingsPanel.tsx` | Minor: remove outer Card wrapper for embedding |
| `src/components/TreatmentPlanOptionsPanel.tsx` | Add consent trigger on finalized plans |
| `src/components/ProcedureExecutionInline.tsx` | Minor: remove outer Card for embedding |
| SQL inserts | Seed 6 test users with roles and assignments |

## Implementation Order

1. Seed test users with roles and assignments
2. Rewrite ClinicalWorkflowPanel to 4-quadrant layout
3. Fix ConsentFormEditor ref warning and move trigger to plan cards
4. Adjust child components for embedded rendering (remove Card wrappers when embedded)
5. Verify consent generation end-to-end

