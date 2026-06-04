## Plan: finish remaining production-readiness items

IPR + extraction logic + edit-mode URL sync already landed. These are the leftover items from the previous plan plus the cross-app sweep it called for. No schema, RBAC, or business-logic changes.

### 1. Finish true read-only mode in PlanEditor
Hide / disable every mutating control when `isEditing === false`, and add a defensive guard at the top of each mutator that no-ops with a "Click Edit to make changes" toast if not editing. Surfaces:
- Feasibility row delete.
- IPR stage assignment dropdown + stage × button.
- Model / Ceph / Image / Video / Audio section delete and replace buttons.
- TableSectionEditor: add a `readOnly` prop so cells, add-row, add-column, delete-row are inert.
- `removeSection`, `removeFeasibilityRow`, IPR stage add/remove, media replace/delete handlers all start with `if (!isEditing) { toast(...); return; }`.

### 2. Reset every file input on PlanEditor
Wrap each `<input type="file">` onChange in `try/finally` that does `e.target.value = ''`, so the same file can be re-selected without renaming: Combined CSV, individual IPR CSV, Movement CSV, PDF/AI parse, Ceph HTML, image, video, audio, model (STL/OBJ).

### 3. Apply the same two patterns on similar surfaces (narrow sweep)
Only the two bug classes — destructive control visible in read-only, and file input not resetting:
- PatientDetail sub-tabs (clinical notes, dental history, medical history): guard delete + inline-edit when not in edit mode.
- ConsentForms, PresetForms, ReportView editors: confirm read-only cannot delete templates/sections.
- File inputs in AgentIngest, CaseSubmission, SnapCapture, ProcedureExecution, PatientAlignersTab (aligner progress photos), ToolsLibrary uploads: add the same `e.target.value = ''` reset.

No edits beyond these two patterns on those surfaces.

### Validation
- `/plan/:id` (no `?edit=1`): zero destructive controls visible; any leftover mutator is a no-op + toast.
- `/plan/:id?edit=1`: full edit, no glitch.
- Same CSV uploaded twice in a row → both load.
- Same-file re-upload works on every swept surface.

### Out of scope
Visual redesign, new features, migrations, RBAC, AI logic, anything not in the two bug classes above.
