

# Clinical Workflow Refactor + Consent Fix + Full Polish

## Problems Found

1. **Consent generation broken in `PatientConsentsTab`** (lines 141-255 of PatientDetail.tsx): Uses `consent_templates(name, category)` relation syntax in `.select()` calls — this fails because `patient_consents` has no declared foreign key to `consent_templates` in the Supabase types. The `ConsentFormEditor.tsx` in the workflow panel handles this correctly with separate lookups, but this dead `PatientConsentsTab` code still exists and may be referenced.

2. **Duplicate consent implementations**: `PatientConsentsTab` (PatientDetail.tsx) and `ConsentFormEditor.tsx` (used inside TreatmentPlanOptionsPanel) both implement consent generation with different approaches. The workflow panel's version works but the old inline one doesn't.

3. **Clinical workflow layout is a static 2x2 grid** — the dental chart doesn't respond to which panel is active. No interactive tooth selection flows into findings or execution. The chart just shows colors but teeth aren't clickable for creating findings or procedures.

4. **Invoice ↔ procedure linkage works** (Billing.tsx reads `procedureIds` from URL params and updates `procedure_records`) — but the flow is fragile (URL-based param passing).

5. **Mobile layout** stacks everything linearly with no sticky chart — chart scrolls away.

## Plan

### 1. Remove dead `PatientConsentsTab` from PatientDetail.tsx
- Delete the `PatientConsentsTab` function (lines 141-255) — consent is now handled inside `ClinicalWorkflowPanel` → `TreatmentPlanOptionsPanel` → `ConsentFormEditor`.
- Remove any remaining references.

### 2. Rewrite `ClinicalWorkflowPanel.tsx` — Interactive Chart-Centric Layout

**Desktop**: Two-column layout — sticky left chart (40%) + right panel with sub-tabs (Findings / Plans / Execution).

**Key change**: The dental chart becomes the **shared tooth-selection surface**.

- Add `selectedTeeth` and `activeTool` state (`'findings' | 'plans' | 'execution'`).
- Clicking a tooth toggles it in `selectedTeeth`. Shift+Click for range.
- Selected teeth are passed down to whichever sub-tab is active:
  - **Findings tab**: Pre-populates the tooth selection in the add-finding form.
  - **Plans tab**: Shows treatment plans + consent (as today).
  - **Execution tab**: Shows procedures + historical ledger.
- Tooth colors: Blue = selected, Amber = finding, Red = in-progress, Green = completed.
- Hover tooltip shows combined per-tooth ledger (findings + procedures, newest first).

**Mobile**: Sticky compact chart at top (collapsible to mini-row), sub-tabs below as full-width scrollable sections.

### 3. Fix `ConsentFormEditor.tsx` 
- The component itself works — the issue is that the `__none__` value is written to `treatment_option_id` as a string rather than `null`. This is already fixed (line 75 normalizes to `null`). Verify the insert actually passes `null`.
- Ensure errors are surfaced via `toast.error`.
- Add a "Preview" toggle for generated consents without entering edit mode.

### 4. Pass `selectedTeeth` from chart into `ClinicalFindingsPanel`
- Add optional `externalSelectedTeeth` and `onExternalTeethChange` props.
- When provided, the findings panel uses these instead of its own internal `selectedTeeth`, hiding its own inline tooth chart (since the parent chart handles it).

### 5. Mobile sticky chart
- On mobile, render the dental chart in a `sticky top-0 z-10` container with a collapse toggle.
- When collapsed, show a single-line summary: "🦷 3 teeth selected · 5 findings · 8 procedures".

### 6. Minor fixes
- Ensure `is_deleted = false` filter on all clinical queries (findings, procedures, plan options).
- Clean up any TypeScript warnings.

## Files

| File | Action |
|---|---|
| `src/components/ClinicalWorkflowPanel.tsx` | Rewrite: interactive chart + sub-tabs |
| `src/components/ClinicalFindingsPanel.tsx` | Add `externalSelectedTeeth` props, hide inline chart when embedded |
| `src/components/ConsentFormEditor.tsx` | Minor: add preview toggle, verify null handling |
| `src/pages/PatientDetail.tsx` | Remove dead `PatientConsentsTab` function |

## Implementation Order

1. Remove `PatientConsentsTab` from PatientDetail.tsx
2. Add external teeth props to `ClinicalFindingsPanel`
3. Rewrite `ClinicalWorkflowPanel` with interactive chart + sub-tabs
4. Mobile sticky chart polish
5. Verify consent + invoice flows work end-to-end

