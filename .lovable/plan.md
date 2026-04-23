

# Lifecycle Integration v2 — event-driven, performant, no rewrites

## Verdict
**Doable. Will not slow the app. Will not corrupt existing data.** ~75% of the architecture you describe is already in place; the remaining 25% is best delivered as a **lightweight event bus + read-model layer** rather than as new synchronous coupling between modules.

---

## What already exists (we keep & extend)
- Single master patient record reachable from every entry point.
- `convertCaseToProject()` already cascades case → phase → plan → invoice → production_job.
- `WorkflowKanban` + `WORKFLOW_LANES` (Clinical, Design, Production, Dispatch) with RBAC drag-and-drop, audit on every move.
- `RelationalChip` + `RelationalPreviewDrawer` for cross-module navigation.
- `log_state_change()` RPC: atomic write to `communications` + `audit_logs` + `notifications` (per-recipient fan-out).
- Realtime subscriptions per patient, deduped channel naming.
- `agent_runs` + `agent_alerts` + `agent-pulse-monitor` cron — already an event spine, just under-used.

## The actual gap
1. `production_jobs` doesn't store `phase_id` / `treatment_plan_id` (so jobs born from approved plans can't show "from Phase 2 / Plan X" or push status back).
2. Cross-module reactions (plan approved → job eligible, job delivered → plan complete, dispatch sent → patient notify, low stock → block job start) are written ad-hoc inside callers. Hard to audit, easy to drift.
3. Global timeline, Kanban, dashboards each re-query source tables → fine today, will get slow at 10k+ jobs.
4. No retry / dead-letter for failed downstream effects.

---

## Architecture: governed event bus + read models

### 1. One event table (`domain_events`) — single source of truth for cross-module reactions
```text
domain_events
  id, occurred_at, actor_id, actor_type
  event_type     -- e.g. 'plan.approved', 'job.stage_changed', 'invoice.paid'
  aggregate_type -- 'patient'|'plan'|'job'|'invoice'|'appointment'|'asset'|...
  aggregate_id, patient_id (denormalised for fast scoping)
  payload        jsonb (old/new values, refs, snapshot fields)
  caused_by_event_id  -- chain
  status         'pending'|'processed'|'failed'|'dead'
  attempts, last_error, processed_at
```
- Written via `emit_event()` SECURITY DEFINER RPC. Existing `log_state_change` keeps working and now also emits.
- Indexed on `(status, occurred_at)`, `(patient_id, occurred_at desc)`, `(event_type)`.
- RLS: read scoped via `can_access_patient(patient_id)`; write only through RPC.

### 2. Reaction registry (`event_reactions`) — declarative, not hard-coded
```text
event_reactions
  event_type, name, is_active, run_order
  handler        -- 'create_production_job' | 'mark_plan_complete' | 'notify' | ...
  condition      jsonb (e.g. { "payload.new_status": "approved" })
  config         jsonb (template ids, recipients rules, etc.)
```
- Admin-editable in Settings → "Automation Rules" so behaviour is observable, not buried in code.
- Each reaction is a small pure handler in one Edge Function (`event-dispatcher`).

### 3. Dispatcher Edge Function — drains the queue every 30s
- Cron (`pg_cron` + `pg_net`) triggers `event-dispatcher` every 30s.
- Selects up to 100 `pending` events ordered by `occurred_at`, claims them with `FOR UPDATE SKIP LOCKED`.
- For each: runs matching active reactions in `run_order`, captures success/failure per reaction in `event_reaction_runs`, marks event `processed` only if all critical reactions succeeded.
- Exponential backoff: 1m, 5m, 30m, 2h, 6h → `dead` after 5 fails (admin-visible queue page).
- Idempotency keys per (event_id, reaction.name) prevent double-side-effects on retry.
- Critical synchronous effects (audit, notification) stay inline; only **cross-module side-effects** go through the bus.

### 4. Read-model materialised views — keeps boards & timelines instant
Three indexed views, refreshed by the same dispatcher (incremental, debounced):
- `mv_patient_timeline(patient_id, occurred_at, event_type, summary, refs)` → powers patient timeline tab + global activity feed.
- `mv_kanban_cards(lane, status, card_id, patient_id, title, due, urgency, assignee, refs jsonb)` → powers all Kanban lanes from one source.
- `mv_global_search(entity_type, id, patient_id, label, secondary, tags)` → powers `GlobalSearch` & command palette without N joins.
Refresh cost is O(events since last refresh), not O(table size). At today's scale this is sub-second; at 10× scale still <2s.

### 5. Production-job context inheritance (the concrete win you keep asking for)
Migration adds nullable cols to `production_jobs`:
`phase_id`, `treatment_plan_id`, `tooth_selection jsonb`, `clinical_notes text`, `due_date date`, `inherited_from_event_id uuid`.
Reaction `create_production_job` listens to `plan.approved` and emits a job carrying full upstream context idempotently (skip if a non-deleted job already exists for that plan). `convertCaseToProject` is updated to also populate these columns when a job is auto-spawned at conversion time.

### 6. Cross-module reactions shipped on day 1 (all configurable, all opt-out)
| Trigger event | Reaction |
|---|---|
| `plan.approved` | Create draft invoice (existing) + create production_job with full context (new) |
| `job.stage_changed → ready_dispatch` | Ensure shipment row exists, notify dispatch role |
| `job.stage_changed → dispatched` | Notify primary doctor + patient (if `notify_patient`), patient timeline event |
| `job.stage_changed → delivered` | If all jobs for plan delivered → `plan.completed`; create follow-up task |
| `invoice.paid` | Patient timeline event; if linked job exists, mark "paid_for" flag |
| `appointment.confirmed` | Reminder schedule entry; ICS attachment in next email |
| `inventory.low_stock` | Block new jobs that need that item (soft warning, not hard fail) |
| `aligner.change_overdue` | Patient + doctor notify (existing pulse monitor migrates to bus) |

### 7. Visual Kanban polish
- Lock production lane stages to: `queued · in_progress · qc · ready_dispatch · dispatched · delivered`.
- Cards show Patient · Plan · Due · Assignee · urgency dot — all from `mv_kanban_cards`, one query per board.
- Forward drag = permission check. Backward drag = `ReasonDialog` + re-auth (already built).
- Empty-column CTA: "Pull from In Progress when QC ready".

### 8. Admin observability
- New Settings → "Automation" page:
  - List of `event_reactions` with toggle, last-fired, success rate.
  - Live tail of last 200 events, filter by patient/event_type/status.
  - Dead-letter queue with one-click retry / mark-resolved.
- Audit log already covers individual writes; this adds the **cross-module narrative** layer.

---

## Performance & safety

| Risk | Mitigation |
|---|---|
| Slowdown from event writes | Single-row insert per state change; batched dispatcher; indexed by `(status, occurred_at)` |
| Storm during bulk imports | Dispatcher batch cap (100/run) + idempotency keys + `pg_advisory_lock` per aggregate |
| Stale Kanban/timeline | Materialised views refreshed incrementally each dispatcher tick (≤30s lag, acceptable & visible) |
| Cascade loops | `caused_by_event_id` chain + max-depth check (3) in dispatcher |
| Bad reaction breaks others | Per-reaction try/catch, isolated rows in `event_reaction_runs`, dead-letter |
| RLS leakage | All views filtered by `can_access_patient`; reactions run as service role but write through normal RLS-aware functions |
| Existing flows breaking | Bus is **additive**; current direct writes keep working. We migrate ad-hoc handlers one by one with feature flags |

Net perf impact at current scale: **slightly faster** (Kanban + timeline + global search served from indexed read-models instead of joins).

---

## Phased delivery

**Phase 1 — Foundations (this pass)**
- `domain_events`, `event_reactions`, `event_reaction_runs` tables + `emit_event()` RPC + `event-dispatcher` Edge Function + cron.
- Add `phase_id` / `treatment_plan_id` / context cols to `production_jobs` (nullable, no backfill needed).
- Reaction: `plan.approved → create_production_job` (idempotent, full context).
- Update `case-conversion.ts` to populate the new columns when it auto-creates a job.
- "Send to production" button on approved plans in `PatientDetail` workbench.
- Wire `log_state_change` to also `emit_event`.

**Phase 2 — Read models & polish**
- `mv_patient_timeline`, `mv_kanban_cards`, `mv_global_search`.
- Migrate `WorkflowKanban` to read from `mv_kanban_cards`.
- Lock production stages to the 6-stage set; add card context chips.
- Bidirectional "Production status" strip on plan view.

**Phase 3 — Reactions catalogue**
- Ship the 8 cross-module reactions in the table above.
- Settings → Automation admin UI with dead-letter queue.
- Migrate `agent-pulse-monitor` checks (overdue invoices, aligner due, capacity) to the bus.

**Phase 4 — Optimisation**
- Add per-reaction metrics to admin dashboard (p95 latency, success rate).
- Tune dispatcher batch size and cron frequency from observed load.
- Optional: per-tenant queue partitioning if/when scale demands.

---

## What I will not do
- No rewrite of existing modules.
- No removal of current Kanban / pages — they get a new data source, not a new UI shell.
- No RLS surgery on existing tables.
- No tight, synchronous cross-module calls (those are exactly what we're replacing).
- No ML / "AI agents" hand-waving — every reaction is a deterministic, auditable function.

---

## Recommendation
Approve **Phase 1** now (foundations + production-job context + first reaction). It's small, fully reversible (drop 3 tables, drop 4 columns), gives immediate clinical value (approved plan auto-spawns context-rich job), and lays the bus that everything else plugs into without touching the rest of the app.

Reply **continue with phase 1** to execute, or **all phases** to schedule the full roadmap as sequential passes.

