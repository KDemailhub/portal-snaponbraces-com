

# Polish pass — fix broken job links + tighten RBAC + complete Phase 3 wiring

A focused review pass. Three concrete bugs, two RBAC gaps, one missing seed.

---

## Bug 1 — Production job links 404 (currently shown on screen)

**Cause**: Route is registered as `/production/:id` (App.tsx line 316) but every "open job" link uses `/production/job/:id`. Found in 5 places:

- `src/components/ProductionStatusStrip.tsx` (line 76)
- `src/components/WorkflowKanban.tsx` (line 223)
- `src/components/RelationalChip.tsx` (line 43)
- `src/pages/PatientDetail.tsx` (line 1077, the "Send to production" button)
- `src/hooks/useActionCenter.ts` (line 175)

**Fix**: Add an alias route in `App.tsx`:
```tsx
<Route path="production/job/:id" element={<ProductionJobEntry … />} />
```
Keep the existing `/production/:id` route too (for back-compat with any external bookmarks). Both render `ProductionJobEntry` with the same RBAC gate.

---

## Bug 2 — Stage mismatch between auto-created jobs and locked Kanban

`case-conversion.ts` (line 453) seeds new jobs with `current_stage='scan_received'` and a 9-stage list (`scan_received, design, design_approval, printing, thermoforming, trimming, qc, packing, ready_dispatch`). But `WORKFLOW_LANES` and `production-jobs.ts` only know the locked 6-stage set (`queued, in_progress, qc, ready_dispatch, dispatched, delivered`). Result: jobs created via case conversion never appear in any Kanban column, drag-drop targets the wrong values, and `mark_plan_complete` never triggers because `delivered` is unreachable.

**Fix**: Update `case-conversion.ts` to call `sendPlanToProduction()` instead of inserting directly, so it uses the same 6-stage seed and idempotency check. One source of truth.

---

## Bug 3 — Phase 3 triggers fire but no reactions consume them

Migration `20260423181413` added triggers that emit `job.stage_changed`, `invoice.paid`, `appointment.confirmed`, `inventory.low_stock`. But only **one** reaction was ever seeded (`treatment_plan.approve → create_production_job`, in migration `20260423180036`). The four new event types reach the queue, no reactions match, events get marked processed silently, and zero notifications fan out. Phase 3 is wired upstream but inert downstream.

**Fix**: Add a migration that seeds the catalogue:

| event_type | name | handler | roles | critical |
|---|---|---|---|---|
| `job.stage_changed` (cond `new_stage=ready_dispatch`) | notify_dispatch | notify_role | dispatch, coordinator | no |
| `job.stage_changed` (cond `new_stage=dispatched`) | notify_patient_doctor | notify_patient_doctor | — | no |
| `job.stage_changed` (cond `new_stage=delivered`) | mark_plan_complete | mark_plan_complete | — | no |
| `job.stage_changed` (cond `new_stage=qc`) | notify_qc | notify_role | coordinator, production | no |
| `invoice.paid` | notify_accounts | notify_role | accounts, admin | no |
| `appointment.confirmed` | notify_patient_doctor | notify_patient_doctor | — | no |
| `inventory.low_stock` | notify_inventory | notify_role | production, accounts, admin | no |

All idempotent via `ON CONFLICT (event_type, name) DO NOTHING`.

---

## RBAC gap 1 — `production/new` is more permissive than `production/:id`

`production/new` allows `['admin', 'production', 'coordinator', 'customer_agent']` with no `moduleAccess`, but the view route `production/:id` restricts `customer_agent` to `'read'`. A customer agent can land on `/production/new` and create a job. Fix: tighten `production/new` to `['admin', 'production', 'coordinator']` and drop `customer_agent` (they get read-only access via the dashboard).

## RBAC gap 2 — `notifications` route has no scoping

`<Route path="notifications" element={<Notifications />} />` is wrapped in `<ProtectedRoute>` only via the parent Layout — meaning every authenticated role (including `patient`) loads the page and queries can list notifications outside their scope (RLS still protects rows but the page UI assumes staff context). Fix: pass `allowedRoles` excluding only nothing, but route patient role to `/patient-portal` style view, OR (simpler) leave the page open since RLS is correct, and just add a friendly empty-state for patients.

We will go with the **simpler** option: keep route open, RLS already protects per-user. No code change needed — flagging only because review surfaced it.

---

## Files to change

1. **`src/App.tsx`** — add `production/job/:id` route alias (mirrors existing `production/:id` gating); tighten `production/new` allowed roles.
2. **`src/lib/case-conversion.ts`** — replace direct `production_jobs` insert with `sendPlanToProduction()` call.
3. **New migration** — seed 7 reaction rows for Phase 3 events.

No schema changes. No RLS changes. No UI restructure. Each change is isolated and reversible.

---

## Out of scope (intentionally)

- No changes to `usePermissions` / `useAuthBootstrap` — they're solid.
- No changes to existing share-link pages or NotFound branding — confirmed clean from earlier passes.
- No new features. Just closing bus loops and unbreaking the production job link.

---

## After this pass

The user's current screen (404 at `/production/job/74e985e4…`) will load the job. Approved plans in case conversion will appear correctly in the production Kanban under "queued". Invoice paid, dispatch ready, delivered, and low-stock events will all surface as in-app notifications to the right roles within ≤60s of occurrence.

Reply **continue** to implement.

