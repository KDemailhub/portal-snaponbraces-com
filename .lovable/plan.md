

## Revamp aligner module → plan-linked, refinement-aware, embedded everywhere

### Core insight from study
- `aligner_treatments` already has `plan_id`, but **nothing reads or writes it**. Plans capture `upperAlignersCount` / `lowerAlignersCount` in feasibility, but starting tracking re-asks the same numbers manually.
- A unique partial index `(patient_id, arch) WHERE status='active'` already enforces "one active arch at a time" — perfect for refinements (must end old series before starting a new one).
- Patient workbench already has an "Aligners" tab using `PatientAlignersTab` → `AlignerManageWidget`. The "Start new arch" button currently bounces to `/command?intent=start_aligner_treatment` (jarring full-page jump → cause of "not able to add new treatment properly").
- No "stop / supersede / refinement" path exists. No way to link tracking back to which plan the numbers came from.

### What changes

**1. Plan ↔ aligner two-way link (no new module)**
- In `PlanEditor` feasibility section, add an inline "Start aligner tracking from this plan" CTA per arch (visible when `upperAlignersCount`/`lowerAlignersCount` set and plan status ≥ approved). Pre-fills count, days, arch, and `plan_id` — no re-typing.
- In `AlignerManageWidget` header, show a `Plan: {name}` chip linking back to the source plan when `plan_id` set. Cross-module context chip.

**2. Refinement / mid-course supersede flow**
- New action **"Start refinement"** in `AlignerManageWidget` (RBAC: doctor/admin/coordinator). Opens dialog: pick reason (`refinement` / `replan` / `mid-course correction`), new total, new days, optional new `plan_id` (suggested = latest approved plan for patient).
- Server-side RPC `supersede_aligner_treatment(_old_id, _new_total, _new_days, _new_plan_id, _reason)`:
  - Marks old treatment `status='superseded'` (new status value, allowed by relaxed CHECK).
  - Stamps `notes` with reason + supersession breadcrumb (`superseded_by` written to a new column).
  - Inserts a fresh `aligner_treatments` row for same arch starting today, total/days from refinement, `plan_id` from picker, with link `superseded_from = old.id`.
  - Pre-creates the change rows (re-uses existing series-creation logic).
  - Notifies team + patient (email + in-app) using existing templates.
- Adds two columns (additive, nullable): `superseded_from uuid`, `superseded_by uuid`. Loosens status CHECK to include `'superseded'`. Backfills nothing.

**3. Inline "Start new arch" — no full-page jump**
- Replace the `navigate('/command?...')` in `PatientAlignersTab` with an inline `Dialog` that mounts `AlignerStartWidget` directly, pre-filled with `patient_id` and (when invoked from a plan) `plan_id`/counts. Closes on success and refreshes the manage widget. Removes the "lost context" feeling.
- When the partial-unique constraint blocks a same-arch start, surface a friendly toast that points to "Start refinement" instead.

**4. Cross-module context chips (consistent everywhere)**
- `AlignerManageWidget` header gets chips: `Patient`, `Plan` (if linked), `Refinement #N` (count of supersessions), `Active arches: U/L`.
- `PatientDetail` Aligners tab gets the same chip strip at the top so the tab is self-explanatory.
- `PlanEditor` feasibility row gets a chip `Tracking: active U·12/20, L·8/18` that deep-links to the patient Aligners tab.
- `Sidebar` / `BottomNav` already wire to the widget; no change.

**5. Bug & polish pass**
- `AlignerStartWidget`: switch to `archesToCreate` loop is correct, but on partial failure (e.g. only lower fails because of a leftover active row) the upper still gets created without the user knowing. Wrap in proper error aggregation with per-arch toast.
- `AlignerManageWidget` line 44: `canSendMessages = !isPatient || true` is dead code → fix to `true` and let the message panel render for everyone.
- `notifications.link` for aligner events points to `/patient/...` (singular); the actual route is `/patients/:id` (plural) → fix dead link.
- `PatientAlignersTab`: pass real `canManage` flag (currently hard-coded `false` in PatientPortal usage — patient view; correct — but the workbench passes patient detail's RBAC; verify both).
- `services/aligner.ts`: `createAlignerTreatment` rethrows the unique-constraint error as raw — translate to "An active {arch} treatment already exists. Use Start refinement instead."

**6. Speed & code health**
- Memoise `INTENT_WIDGETS` object — already a const, but ensure no re-import on every IntentBar render (verify).
- Add an index `aligner_treatments(plan_id) WHERE plan_id IS NOT NULL` is already present — keep.
- Drop the unused `recipient_overrides` jsonb column from inserts (already defaults `{}`) — no migration needed, just trim payload.
- `AlignerManageWidget` sub-tabs (Team / Adjust / Messages) lazy-render their content (currently all mount with `<Tabs>`). Move heavy panels behind their respective `TabsContent` only — already so via Radix, fine.

**7. Security**
- `supersede_aligner_treatment` RPC: SECURITY DEFINER, validates `has_role(admin/doctor/coordinator) AND can_access_patient`.
- New columns: no separate RLS — inherits `aligner_treatments` policies.
- Loosened status CHECK keeps existing values + adds `'superseded'` only.

### Files touched
- New SQL migration: 2 columns + CHECK update + new RPC `supersede_aligner_treatment`.
- `src/services/aligner.ts` — `supersedeTreatment()`, friendlier errors, `plan_id` plumbed.
- `src/components/hub/AlignerManageWidget.tsx` — Plan chip, Refinement dialog & action, dead-code & link fixes.
- `src/components/hub/AlignerStartWidget.tsx` — accepts `plan_id` entity, per-arch error aggregation.
- `src/components/aligner/PatientAlignersTab.tsx` — inline Dialog instead of route jump; refresh-after-save.
- `src/pages/PlanEditor.tsx` — "Start tracking from this plan" CTA per arch in feasibility section + active-tracking chip.
- `src/pages/PatientDetail.tsx` — pass through `canManage` correctly.
- `src/lib/notifications.ts` (or call sites) — fix `/patient/` → `/patients/` link path.

### Acceptance test
1. Open a patient with an approved plan that has `upperAlignersCount=20`. In Plan Editor a "Start tracking · Upper · 20 stages" button appears → click → dialog pre-fills → Save → returns to Plan Editor with chip "Tracking: U 1/20".
2. In Aligners tab, header shows Patient, Arch, Plan chip. Click Plan chip → navigates to plan.
3. Click "Start refinement" on Upper → dialog → enter total=14 days=10 reason="refinement" → Save. Old treatment becomes `superseded`, new one starts today at #1 with 14 stages, change rows generated, doctor + patient notified.
4. Try to "Start new arch · Upper" while one active → toast says "active treatment exists, use Start refinement".
5. Patient logs in to portal Aligners tab — sees both arches' progress, can confirm current stage with note + photo, sees no Refinement / Adjust buttons.

