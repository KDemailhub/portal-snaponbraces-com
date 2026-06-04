## Plan: make plan editing and CSV/IPR rendering production-ready

### What I found

1. **Edit mode is getting overwritten after plan load**
   - `PlanEditor` initializes edit mode from `?edit=1`, but `loadPlan()` later forces `setIsEditing(false)` for saved/published plans.
   - Result: the URL says edit mode, but the UI shows the **Edit** button and behaves inconsistently until the user clicks Edit again.

2. **Read-only mode is not truly read-only**
   - Section delete buttons and several inline edit controls are rendered even when `isEditing === false`.
   - `removeSection()` also has no internal edit-mode guard, so deletion can still happen from read-only UI.

3. **Repeated CSV upload is flaky because file inputs are not reset**
   - Several file inputs do not clear `e.target.value` after parsing.
   - Browsers often do not fire `onChange` if the same file is selected again, which explains “sometimes it loads, sometimes it doesn’t.”

4. **Blank movement teeth are being treated as extracted**
   - Current extraction detection marks a tooth as extracted when all movement delta values are blank/zero.
   - In the uploaded sample, teeth like **48, 47, 37** have blank delta movement cells but still have baseline tooth rows. Clinically this should mean **no movement shown / blank**, not “missing tooth.”
   - That is why the IPR chart strikes them out red.

5. **IPR contact-surface logic should be centralized**
   - `csv-parser.ts` and `IPRQuadrantDiagram.tsx` each calculate contacts separately.
   - I will keep the corrected orthodontic rule consistent everywhere:
     - **11–21 and 41–31:** mesial + mesial.
     - All other contacts: distal surface of the tooth closer to the midline/anterior side + mesial surface of the posterior/back tooth.

---

## Implementation steps

### 1. Stabilize PlanEditor edit mode
- Sync `isEditing` from the URL whenever `id` or `searchParams` changes.
- Update `loadPlan()` so it does **not** override explicit `?edit=1`.
- Ensure Cancel strips `?edit=1`, reloads saved data, and returns to a clean read-only state.
- Ensure Save strips `?edit=1` after save, as it already tries to do.

### 2. Make read-only mode genuinely read-only
- Add a defensive guard inside `removeSection()`:
  - If not editing, show “Click Edit to make changes” and do nothing.
- Hide or disable section destructive controls unless `isEditing` is true:
  - Section tabs rename/delete.
  - Feasibility delete button.
  - IPR stage assignment and stage delete controls.
  - Model/Ceph/Image/Video/Audio/Table section delete/edit controls.
- Pass disabled/read-only state into child editors where already supported, especially `TableSectionEditor`.

### 3. Fix repeated file uploads
- Reset file inputs after every upload attempt, success or failure, for:
  - Combined CSV.
  - Individual IPR CSV.
  - Movement CSV.
  - PDF/AI parse upload.
  - Ceph HTML upload.
  - Image/video/audio uploads.
- This will let users upload the same corrected file multiple times without needing to rename it or refresh.

### 4. Correct blank-vs-extraction clinical logic
- Change extraction detection so blank movement deltas alone do **not** mean extraction.
- Treat extraction as explicit only when the source data clearly indicates missing/extracted, or when a user manually annotates a tooth as extraction.
- For this sample CSV:
  - 48, 47, 37 should remain visible and blank, not red/struck out.
  - Any teeth with no movement/IPR should render as empty/blank cells.

### 5. Unify IPR surface pairing
- Create a single shared helper for IPR contact surfaces in `csv-parser.ts`.
- Use that helper from both:
  - `getContactIPR()`.
  - `IPRQuadrantDiagram`.
- Preserve the recent left-side fix, but make the rule match your description clearly:
  - Midline: mesial-mesial.
  - Right and left sides: anterior/midline-side tooth distal + posterior/back tooth mesial, based on the current FDI/Palmer display order.

### 6. Improve rendering of blanks
- In movement tables/charts, keep blank values blank instead of converting them visually into extraction state.
- In IPR diagrams, render:
  - no IPR value: empty cell.
  - user-marked extraction: extraction/missing visual.
  - CSV blank movement: normal tooth number, no strike-through.

### 7. Check similar nearby issues
- Apply the same read-only/destructive-control pattern to adjacent plan/clinical surfaces where the same bug appears.
- Focus only on production-readiness issues similar to this request, not broad redesign or unrelated modules.

### Validation
- Use the uploaded sample CSV to verify:
  - repeated upload fires every time.
  - 48, 47, 37 are not struck out.
  - blank/no movement teeth stay blank.
  - IPR values still appear at the correct contacts.
- Verify opening `/plan/:id?edit=1` starts in edit mode immediately and does not show the Edit button.
- Verify read-only mode cannot delete or mutate sections.