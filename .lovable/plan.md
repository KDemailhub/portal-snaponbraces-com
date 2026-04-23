

# Comprehensive review — bugs, gaps, RBAC, and the lifecycle bus

This is a full-application audit, not a vague pass. Findings are grouped by severity. Recommended fixes are scoped, additive and reversible.

---

## 🔴 P0 — Bugs that break behaviour today

### 1. Duplicate event reactions (most damaging)
The seed migration ran twice (or seeded both name conventions), so every Phase-3 event currently has **two reactions firing**. Live data:

| event_type | duplicate reactions |
|---|---|
| `job.stage_changed` (ready_dispatch) | `notify_dispatch` + `notify_dispatch_ready` |
| `job.stage_changed` (dispatched) | `notify_dispatched` + `notify_patient_doctor_dispatched` |
| `appointment.confirmed` | `reminder_appointment` + `notify_patient_doctor_appt` |
| `inventory.low_stock` | `low_stock_alert` + `notify_inventory` |
| `invoice.paid` | `patient_timeline_paid` + `notify_accounts` |
| `treatment_plan.publish` | active second `create_production_job` (would double-spawn jobs on publish in addition to approve) |

Result: every notification fires twice; production jobs would spawn twice if publish event ever emits.

### 2. Condition key mismatch silently disables filters
Dispatcher's `matchesCondition` accepts both `payload.X` and `X` paths, BUT the seed conditions are inconsistent: some say `{"new_stage":"qc"}` (matches because dispatcher strips `payload.` prefix only), others say `{"payload.new_stage":"delivered"}`. **All happen to work**, but the inconsistency is fragile and will break the next time a non-payload condition is added.

### 3. `case-conversion.ts` no longer creates jobs at conversion time
The refactor to `sendPlanToProduction()` only runs **if there is a non-zero rate plan AND a first plan id is captured into `firstPlanId`**. Need to verify the call still happens — db shows 2 jobs at legacy `scan_received` and only 1 at `queued`, suggesting the new path isn't being exercised by recent imports. Confirm by reading lines 405-496 of `case-conversion.ts`.

### 4. `mark_plan_complete` reads wrong payload field
Handler reads `ev.payload.treatment_plan_id`, but `emit_job_stage_changed` trigger payload (per migration) likely puts it as `treatment_plan_id` at the top level — needs verification. If absent, **plan completion never auto-fires** even when all jobs reach `delivered`. Fallback: look it up from `production_jobs` by `aggregate_id` (which is the job id).

### 5. Backoff bug — failed events stop retrying
`processBatch` re-claims events with `status IN ('pending','failed')` AND `next_attempt_at <= now()`, but `claim_pending_events` flips them to `processing` without resetting `next_attempt_at`. Failed→processing→failed loop never schedules `next_attempt_at` correctly because `claim_pending_events` doesn't honour it on re-claim of `failed` rows whose `next_attempt_at` is in the future. Acceptable today (no failures), but a latent bug.

### 6. Two legacy jobs invisible in Kanban
Jobs at `current_stage='scan_received'` (created before stage lockdown) won't appear in any of the 6 locked columns. They're orphans.

---

## 🟠 P1 — Security & RBAC gaps

### 7. Linter warnings: 4 functions have mutable `search_path`
The 4 new emit triggers (`emit_job_stage_changed`, `emit_invoice_paid`, `emit_appointment_confirmed`, `emit_inventory_low_stock`) need `SET search_path = public`. Without this, a malicious schema-shadowing attack could redirect calls.

### 8. Two extensions in `public` schema
Likely `pg_net` and `pg_cron`. Should be moved to `extensions` schema for hygiene (low urgency, just lint cleanup).

### 9. `notifications` route is unscoped
`<Route path="notifications" element={<Notifications />} />` lacks `allowedRoles`, so patient role loads a staff-oriented page. RLS protects rows, but UX is wrong. Either reroute patients to `/patient-portal` or add a patient-friendly empty state.

### 10. `messages` route is unscoped
Same pattern — open to all authenticated users including patients, while the `Messages` page assumes staff context.

### 11. `agent_alerts` SELECT policy gap for new roles
RLS allows `admin/doctor/coordinator/clinical/production/dispatch/designer/customer_agent/accounts` but **not `receptionist` or `sales`** — they may legitimately need to see alerts (e.g. low stock for a sales rep selling that item). Worth adding to the role list.

### 12. `audit_logs` staff-read policy doesn't cover `receptionist`
`receptionist` cannot read appointment-related audit entries even though they manage them. Add `appointment` target_type for receptionist.

### 13. `inventory_items` SELECT policy missing `sales` and `designer`
Designers consume materials, sales need stock visibility for quotes. They currently can't read inventory.

---

## 🟡 P2 — Vision gaps (lifecycle integration not yet complete)

### 14. Bus is wired upstream for plan + job + invoice + appointment + inventory only
Missing emit triggers / call sites for:
- `case_request.submitted` (entry-point fan-out to coordinators/sales)
- `case_request.converted` (so CRM/sales know the conversion)
- `consent.signed` (clinical workflow gate)
- `appointment.no_show` and `appointment.cancelled` (rebooking workflow)
- `clinical_finding.created` (treatment-plan-suggestion trigger)
- `aligner.change_overdue` (`agent-pulse-monitor` writes alerts but doesn't emit events — should migrate to bus per Phase 3 plan)
- `shipment.created` and `shipment.delivered` (dispatch lifecycle)
- `payment.recorded` and `invoice.overdue`

### 15. Bidirectional production status not yet shown on plan view
`ProductionStatusStrip` was added to `PatientDetail`, but the **Plan editor** (`/plan/:id`) does not show "this plan has 1 active production job at QC". One-way visibility.

### 16. No "Lifecycle Timeline" view exists yet
The `domain_events` table now contains the cross-module narrative, but there's no patient-scoped UI that renders it. Users still piece together state from individual modules. A simple timeline tab on `PatientDetail` reading from `domain_events WHERE patient_id = X` would unlock the vision.

### 17. `agent-pulse-monitor` is duplicating the bus
Pulse monitor still writes notifications + agent_alerts directly for overdue invoices, aligner due, and capacity. Per Phase 3 intent, these should emit `invoice.overdue`, `aligner.change_overdue`, `production.capacity_overload` events and let reactions handle fan-out. Otherwise we have **two parallel notification systems** that can drift.

### 18. No "back-pressure" in event chain
`emit_event` enforces depth ≤ 5, good. But there's no per-aggregate rate limiting. A bulk script that updates 1000 invoices to `paid` would emit 1000 events; dispatcher batches at 50/min so backlog clears in 20 minutes — acceptable, but worth documenting.

---

## 🟢 P3 — Polish / consistency

### 19. `treatment_plan.publish` reaction is inactive but exists
Should be deleted, not just disabled — it confuses the admin UI ("why is there a duplicate?").

### 20. `event_reaction_runs` has no admin UI surface
The dispatcher writes per-reaction outcome rows that nobody can see. Add a "Reaction runs" sub-tab in `AdminAutomation` or a fold-out under each event row.

### 21. `RecentlyViewedStrip`, `ConnectionPill`, `FloatingDock` mount for patient role
These chrome components assume staff context. Need to gate on `role !== 'patient'`.

### 22. `ProductionJobEntry` form has 9-stage label dictionary
`STAGE_LABELS` constant in the page still includes legacy stages (`scan_received`, etc.) from before lockdown. Will display "(unknown stage)" gracefully but should be trimmed to the locked 6.

### 23. Memory file `production-integration/ecosystem-links` is stale
Says "case conversion auto-creates production jobs" — true, but doesn't reflect the new event-bus path. Update memory.

---

## Proposed fix pass (single migration + targeted edits)

### Migration `polish_v2_cleanup`
```sql
-- 1. Remove duplicate reactions (keep the descriptive ones)
DELETE FROM event_reactions WHERE name IN (
  'notify_dispatch_ready','notify_dispatched',
  'reminder_appointment','low_stock_alert','patient_timeline_paid'
);
-- 2. Remove inactive duplicate publish handler
DELETE FROM event_reactions
 WHERE event_type='treatment_plan.publish' AND name='create_production_job';
-- 3. Normalise condition keys to payload.* form
UPDATE event_reactions SET condition='{"payload.new_stage":"ready_dispatch"}'::jsonb
 WHERE name='notify_dispatch';
UPDATE event_reactions SET condition='{"payload.new_stage":"dispatched"}'::jsonb
 WHERE name='notify_patient_doctor_dispatched';
UPDATE event_reactions SET condition='{"payload.new_stage":"qc"}'::jsonb
 WHERE name='notify_qc';
-- 4. Fix mutable search_path on 4 emit functions
ALTER FUNCTION public.emit_job_stage_changed() SET search_path=public;
ALTER FUNCTION public.emit_invoice_paid() SET search_path=public;
ALTER FUNCTION public.emit_appointment_confirmed() SET search_path=public;
ALTER FUNCTION public.emit_inventory_low_stock() SET search_path=public;
-- 5. Reset next_attempt_at on claim so failed re-claims schedule properly
CREATE OR REPLACE FUNCTION public.claim_pending_events(_limit int DEFAULT 50)
  RETURNS SETOF domain_events LANGUAGE plpgsql SECURITY DEFINER
  SET search_path=public AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.domain_events
     WHERE status IN ('pending','failed')
       AND (next_attempt_at IS NULL OR next_attempt_at <= now())
     ORDER BY occurred_at ASC LIMIT _limit FOR UPDATE SKIP LOCKED)
  UPDATE public.domain_events e
     SET status='processing', next_attempt_at=NULL
    FROM due WHERE e.id=due.id RETURNING e.*;
END$$;
-- 6. Migrate orphan jobs to the locked stage set
UPDATE production_jobs SET current_stage='queued'
 WHERE current_stage NOT IN ('queued','in_progress','qc','ready_dispatch','dispatched','delivered')
   AND is_deleted=false;
-- 7. RBAC: extend agent_alerts SELECT to receptionist + sales
DROP POLICY "Staff read scoped agent_alerts" ON agent_alerts;
CREATE POLICY "Staff read scoped agent_alerts" ON agent_alerts FOR SELECT TO authenticated USING (
  has_role(auth.uid(),'admin') OR
  (role_scope IS NOT NULL AND has_role(auth.uid(), role_scope)) OR
  (role_scope IS NULL AND (
    has_role(auth.uid(),'admin') OR has_role(auth.uid(),'doctor') OR
    has_role(auth.uid(),'coordinator') OR has_role(auth.uid(),'clinical') OR
    has_role(auth.uid(),'production') OR has_role(auth.uid(),'dispatch') OR
    has_role(auth.uid(),'designer') OR has_role(auth.uid(),'customer_agent') OR
    has_role(auth.uid(),'accounts') OR has_role(auth.uid(),'receptionist') OR
    has_role(auth.uid(),'sales')
  ))
);
-- 8. RBAC: extend inventory read to designer + sales
DROP POLICY "Staff read inventory" ON inventory_items;
CREATE POLICY "Staff read inventory" ON inventory_items FOR SELECT TO authenticated USING (
  has_role(auth.uid(),'production') OR has_role(auth.uid(),'coordinator') OR
  has_role(auth.uid(),'dispatch') OR has_role(auth.uid(),'accounts') OR
  has_role(auth.uid(),'designer') OR has_role(auth.uid(),'sales')
);
```

### Code edits
- **`src/App.tsx`**: gate `notifications` route to staff roles, redirect patient to `/patient-portal`; same for `messages`.
- **`supabase/functions/event-dispatcher/index.ts`**:
  - Fix `mark_plan_complete` — when `ev.aggregate_type='production_job'`, look up `treatment_plan_id` from the job by `aggregate_id` instead of payload.
  - Add handler `notify_inventory_block_jobs` (warns when low-stock event fires for an item used by an in-progress job — soft warn, no hard block).
- **`src/pages/PatientDetail.tsx`**: add **"Lifecycle Timeline"** tab reading from `domain_events WHERE patient_id=:id ORDER BY occurred_at DESC LIMIT 100` with a humanised renderer.
- **`src/pages/PlanEditor.tsx`**: mount `<ProductionStatusStrip planId={id} />` at the top so plan→production is bidirectional.
- **`src/components/RecentlyViewedStrip.tsx`** + `FloatingDock` + `ConnectionPill`: bail out early when role is `patient`.
- **`src/pages/ProductionJobEntry.tsx`**: trim `STAGE_LABELS` to the 6 locked stages.
- **Memory update**: `mem://features/production-integration/ecosystem-links` → reflect event-bus path.

### New emit triggers (additive — no break risk)
- `case_request.submitted` on `case_requests` AFTER UPDATE OF status WHEN new.status='submitted'.
- `case_request.converted` AFTER UPDATE OF converted_at.
- `consent.signed` on `consents` (verify table exists).
- `clinical_finding.created` AFTER INSERT.
- Migrate `agent-pulse-monitor` checks (overdue invoices, aligner due, capacity) to call `emit_event` instead of writing directly to `notifications`/`agent_alerts`.

---

## What NOT to do

- No schema rewrites. No table renames. No RLS surgery on existing tables (only additive policy expansion).
- No new "AI agent" — the bus is the system. Reactions stay deterministic.
- No removal of `agent-pulse-monitor` until its checks are migrated to bus events (overlap is OK during transition).
- No PWA/offline rework — out of scope.

---

## Order of execution (single approval)

1. Run cleanup migration (fixes #1, #2, #5, #6, #7, #11, #13, #19).
2. Patch dispatcher `mark_plan_complete` + add inventory soft-warn handler (#4).
3. App.tsx route gating for patient on `notifications`/`messages` (#9, #10).
4. Add Lifecycle Timeline tab + Plan-side Production strip (#15, #16).
5. Trim chrome for patient role (#21).
6. Trim `STAGE_LABELS` (#22).
7. Add new emit triggers + migrate pulse-monitor to bus (#14, #17).
8. Add `event_reaction_runs` fold-out in AdminAutomation (#20).
9. Update memory file (#23).

Net result: zero double-fires, all roles see what they should, lifecycle visible end-to-end, security lint clean for our new code.

Reply **continue** to execute, or pick a subset by number.

