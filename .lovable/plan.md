

# SOAP Fix + Clinical Module Bugs + Application Improvements

## Root Cause: SOAP Notes Not Working

**Bug in `ClinicalNotes.tsx` line 14**: The route is `/clinical-notes/:patientId` but the component reads `useParams()` as `{ id: patientId }`. Since the URL param is named `patientId`, not `id`, it returns `undefined`. All queries fail silently — no notes load, no notes can be saved.

**Fix**: Change `const { id: patientId } = useParams()` → `const { patientId } = useParams()`

**Secondary bug**: Line 32-33 missing `.eq('is_deleted', false)` filter — deleted notes would appear in the list.

## Additional Bugs Found

1. **ClinicalNotes missing `is_deleted` filter** — soft-deleted notes show up
2. **SOAPNoteEditor `icd10_codes` format mismatch** — saves as string array `["K02.1"]` but `ai-clinical-notes` returns string array too; however the ICD10Picker and badge rendering expect mixed object/string arrays causing display issues
3. **`ai-clinical-notes` edge function** uses `tool_choice: { type: "function" }` format which may not be supported by all gateway models — should add fallback parsing

## Plan

### Step 1: Fix SOAP Notes Page (Critical)
**File**: `src/pages/ClinicalNotes.tsx`
- Fix `useParams` destructuring: `{ patientId }` instead of `{ id: patientId }`
- Add `.eq('is_deleted', false)` to notes query
- Add delete functionality for notes (admin/provider)
- Show provider name on note cards

### Step 2: Harden SOAPNoteEditor
**File**: `src/components/SOAPNoteEditor.tsx`
- Normalize ICD10 codes on load (handle both `"K02.1"` and `{code:"K02.1"}` formats)
- Add `ai_generated: true` flag when saving notes populated from voice transcription
- Show loading state during save more clearly

### Step 3: Fix `ai-clinical-notes` Edge Function
**File**: `supabase/functions/ai-clinical-notes/index.ts`
- Add fallback: if `tool_calls` not present, parse JSON from `content` field
- Normalize ICD10 code output format

### Step 4: Improvements — Quick Wins Across Modules

**a. Clinical Tab Default** (`PatientDetail.tsx`)
- For doctors, default to `procedures` (Clinical) tab instead of `workbench`

**b. SOAP Notes link in Clinical Summary** (`ClinicalWorkflowPanel.tsx`)
- Show count of clinical notes in the summary card

**c. Breadcrumb navigation** (`ClinicalNotes.tsx`)
- Add patient name + link back to patient detail instead of just browser back

**d. Empty state improvements**
- Better empty states with action prompts across clinical panels

### Step 5: New Feature — Clinical Note Templates
- Add preset SOAP templates (e.g., "Orthodontic Follow-up", "Emergency Visit", "New Patient Exam")
- Doctor can select a template to pre-fill SOAP fields before editing
- Uses existing `presets` table with `type: 'soap_template'`

### Step 6: New Feature — Procedure-to-Note Linking
- When completing a procedure in `ProcedureExecutionInline`, auto-create a minimal clinical note linked via `appointment_id`
- Show linked procedures on SOAP note cards

## Files to Modify

| File | Action |
|---|---|
| `src/pages/ClinicalNotes.tsx` | Fix useParams bug, add is_deleted filter, add delete, show provider |
| `src/components/SOAPNoteEditor.tsx` | Normalize ICD10 codes, add ai_generated flag, add template selector |
| `supabase/functions/ai-clinical-notes/index.ts` | Add content fallback parsing |
| `src/components/ClinicalWorkflowPanel.tsx` | Add notes count to summary |
| `src/pages/PatientDetail.tsx` | Default tab for doctors |
| `src/components/ProcedureExecutionInline.tsx` | Auto-create note on procedure completion |

## Implementation Order
1. Fix ClinicalNotes useParams bug (critical — SOAP broken without this)
2. Add is_deleted filter + provider names
3. Harden SOAPNoteEditor ICD10 handling
4. Fix ai-clinical-notes fallback
5. Doctor default tab + notes count in summary
6. SOAP templates + procedure-note linking

