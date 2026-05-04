## Phase A — Critical fixes (do now)

### 1. Patient mini-app link "error screen" — root cause found

The RPC `get_patient_portal(_token uuid)` does:
```sql
WHERE share_token = _token
```
but `patients.share_token` is **text**, while `_token` is **uuid**. PostgreSQL throws `42883: operator does not exist: text = uuid` for every anon call → `PatientPortalPublic.tsx` shows the "Link not found" error screen for **every** patient link.

I reproduced it with a direct REST call as anon: confirmed 42883.

**Fix:** new migration changing both portal RPCs to compare with an explicit cast:
- `get_patient_portal(_token uuid)` → `WHERE share_token = _token::text`
- `submit_patient_portal_action(_token uuid, ...)` → same cast (likely same bug)
- Re-grant `EXECUTE` to `anon` (already in place, keep)

No client changes needed. Existing token `5d555daa-…` will start working immediately.

### 2. Email sending — persisting "enabled" across workspace switches

Diagnosis from `email_send_log`:
- 16:00 send → `dlq` with `Emails disabled for this project`
- 16:16 send (after I re-enabled) → `sent` ✅

So the pipeline works. The DLQ rows came from the **project-level emails toggle being off**. That toggle is already project-scoped (not workspace-scoped) — switching workspaces does not turn it off. What likely happened: a prior step disabled it, and re-enabling now persists.

To make this durable and visible:
1. Verify the toggle is **on** right now (it is — the 16:16 send confirms).
2. Add a guardrail panel in `/admin/health` → **Email pipeline** card already added: extend it to show a clear "Project Emails: ENABLED/DISABLED" badge sourced from a server-side check (call `email_domain--check_email_domain_status` equivalent via an edge function) so any future flip is immediately visible.
3. Add a startup probe in `process-email-queue` logs (one-line warning) when `emails_disabled` is encountered so DLQ root-cause is unambiguous.
4. **Replay the DLQ:** I will write a one-shot script that re-enqueues the 3 recent DLQ rows so missed notifications go out.

I will NOT touch domain settings or workspace-level email infra — those are already correct (`notify.portal.snaponbraces.in` is verified).

---

## Phase B — Idea evaluation (no code yet, present for approval before building)

### 3. Browser-tab style horizontal navigation under the header

**Verdict: feasible, high value, medium effort.** Fits the existing single-page React Router shell.

Proposed shape:
```text
[Header — logo, search, profile]
[Tab bar — Patient A | Plan #42 | Inventory | + ]   ← new strip
[ModuleAccentStrip + page content of active tab    ]
```

Mechanics:
- New `useOpenTabs` zustand store: `{ id, kind, entityId?, route, title, scrollY }[]` persisted in `sessionStorage`.
- `<TabBar />` rendered in `Layout.tsx` between `Header` and `Outlet`. Each tab is a route snapshot. Clicking a tab calls `navigate(tab.route)`.
- "+" opens the existing Quick Nav popover (already in `Header.tsx`) repositioned to act as the tab opener.
- **Dedup rule:** any `navigateTo()` (RelationalNav, RelationalChip, deep links, command palette) checks if a tab with the same `route` already exists. If yes → activate that tab instead of opening a new one. This is the key "no duplicate" guarantee.
- Scroll position is restored per-tab via the existing `ScrollToTop` swap.
- Route-level state continues to live in URL params, so reloading a tab gives identical content.

Risks & mitigations:
- Memory: cap at 12 tabs; evict LRU.
- Mobile: hide tab bar < `sm`; show it as a horizontal scroll strip with current tab highlighted (matches the existing `PatientContextStrip` mobile pattern).
- Breaks no existing wiring — `RelationalNav` preview drawer stays as the in-context preview; tabs are for full pages only.

Phasing:
- **B-3.1**: Tab store + `<TabBar />` + dedup logic on `navigate`.
- **B-3.2**: Wire Quick Nav "+" + drag-reorder + close-other-tabs.
- **B-3.3**: Persistence + middle-click open-in-new-tab via `Cmd/Ctrl+click`.

### 4. Inter-module Kanban (drag a card from Plan → Production → Invoice → Dispatch)

**Verdict: feasible within current schema, but requires a typed transition contract — do not free-form drag.** Otherwise wiring/RLS/state-machine integrity will break.

Why it works: every transactional entity in this app already has `patient_id` (the universal project key per project memory) and an explicit state column. The codebase already has `logStateChange()` (`src/lib/state-change.ts`) — a single SECURITY DEFINER RPC that atomically writes the timeline row, audit row, and notification fan-out. That is the safe pivot point.

Design:
- New table `cross_module_transitions(from_entity, from_state, to_entity, to_state, condition_sql, action_rpc)` — declarative whitelist of allowed inter-module moves. Examples:
  - `treatment_plan.approved` → creates `production_job(pending)` (already exists via `case-conversion.ts` — formalise it here)
  - `production_job.ready_to_dispatch` → creates `shipment(packed)`
  - `shipment.delivered` → unlocks `invoice(draftable)`
  - `appointment.checked_in` → opens `clinical_note(in_progress)`
- New unified `<CrossModuleKanban />` page at `/flow` with swim-lanes per module and visual arrows showing legal transitions. Drag a card to another lane → calls the matching `action_rpc` through `logStateChange()`.
- Intra-module Kanban (the existing `WorkflowKanban.tsx`) stays unchanged; cross-module is a new view layer that **reads** the same data.
- RLS: every `action_rpc` keeps the existing `can_access_patient()` check; no role bypass.
- Idempotency: each transition uses `(source_id, target_kind)` as a uniqueness key so double-drops do not duplicate downstream rows.

Risks & mitigations:
- Confusion with existing per-module boards → keep `/flow` as opt-in, don't replace existing Kanbans.
- Over-broad permissions → admin-only initially; per-role allow-list later.
- Hidden side-effects → every transition row in the table includes `description` field shown in the confirm dialog so the user sees what will happen.

Phasing:
- **B-4.1**: Create `cross_module_transitions` table + seed the 4 transitions already implemented implicitly today.
- **B-4.2**: Build `/flow` read-only Sankey/Kanban hybrid showing live counts per state (no drag yet) — ships value immediately.
- **B-4.3**: Add drag-to-transition with confirmation dialog.
- **B-4.4**: Expose to non-admin roles per transition.

---

## What I will do once you approve

1. Phase A (both fixes) — single migration + a DLQ replay script + AdminHealth badge enhancement. ~5 file changes.
2. Wait for your go-ahead before starting Phase B-3 or B-4 (each is its own multi-step build).

Tell me: **"go A only"**, **"go A + B-3"**, **"go A + B-4"**, or **"go all"**.