

## Round 6 — Granular RBAC, Workflow Kanbans, Action Center, Search & Export

### Application history & current state (analysis summary)

This dental lab platform has organically grown a powerful clinical/production/billing engine on top of a **3-level access model** (`role` → `useModuleAccess` `full|read|domain|none` → record-level `can_access_patient`). It ships role-aware Kanbans (plans/cases/aligners) on `/kanban`, an audit-logs page, transactional notifications, domain-scoped audit reads, and a recent service-driven case request rebuild (Rounds 1–5). Gaps confirmed:
- Permission model is **role-coded** in `App.tsx` route guards, not data-driven — no per-user override, no per-action matrix.
- Kanban exists for *plans / cases / aligners* but not for **clinical, design, production, dispatch** workflow lanes.
- No unified **Action Center** — pending approvals, remarks, escalations live in separate pages (Notifications, Inbox, Plans, Cases).
- Search is per-page only — no cross-entity structured search by parameters / teeth / notes / status.
- Export utilities (`src/lib/exporters.ts`) exist but are not surfaced as an admin-wide **dataset export**.
- Mobile dental chart fits at 360px (rows wrap) but quadrants are not visually grouped — at 390px the row crowds into one line.

What follows builds on these foundations without breaking them.

---

### A. Granular permission system (data-driven, matrix UI)

**Schema (new tables)**
```sql
permissions(id, module, action)              -- e.g. ('clinical','approve')
role_permissions(role, permission_id, scope) -- defaults per role
user_permission_overrides(user_id, permission_id, granted bool, scope)
                                             -- additive grant or explicit deny
```
Modules: `clinical, design, production, dispatch, invoicing, finance, crm, communications, assets, kanban, audit, settings, presets, kiosk`.
Actions: `view, create, edit, approve, delete, export, administer`.
Scope (optional): `'global' | 'own' | 'assigned' | 'company'` — reuses existing assignment data.

Effective permission = `role_permissions ∪ user_permission_overrides (granted=true) − user_permission_overrides (granted=false)`. Resolved server-side via SECURITY DEFINER:
```sql
public.has_permission(_user uuid, _module text, _action text) returns boolean
```
Used by RLS where it strengthens existing policies; used by UI through a typed client hook.

**Client integration**
- New `usePermissions()` hook reads + caches the resolved set via `AuthBootstrap` (one call per session).
- New `<Can module="invoicing" action="approve">…</Can>` guard component.
- `ProtectedRoute` extended with `requirePermission={{module,action}}`; legacy `requireAdmin` / `allowedRoles` kept and translated to permission checks under the hood (no breaking churn).
- Backwards-compat seeder migration produces `role_permissions` rows that exactly reproduce today's `App.tsx` matrix — go-live behaviour unchanged on day 1.

**Admin Permission Matrix UI** (new tab inside Team Management → user row → "Permissions"):
```text
                    view  create  edit  approve  delete  export  admin
 Clinical            ●     ●       ●     ○        ○       ●       ○
 Design              ●     ○       ●     ○        ○       ○       ○
 Production          ●     ●       ●     ●        ○       ●       ○
 Dispatch            ●     ○       ●     ○        ○       ○       ○
 Invoicing           ●     ●       ●     ○        ○       ●       ○
 Finance             ○     ○       ○     ○        ○       ○       ○
 CRM                 ●     ●       ●     ○        ○       ●       ○
 Communications     ●     ●       ●     ○        ○       ○       ○
 Assets              ●     ●       ●     ○        ○       ●       ○
                    [Reset to role default]   [Save]
```
- Top of dialog: select **role default** (auto-fills the matrix from `role_permissions`).
- Per-cell tri-state: **inherit / grant / deny**, with badge showing the source.
- Diff summary at bottom listing every override before save; writes one `audit_logs` entry per change.

### B. Workflow-driven Kanban boards (one route, lane switcher)

`/kanban` (existing) gets new tabs alongside Plans / Cases / Aligners:
- **Clinical** — columns: New Findings → Plan Pending → Plan Approved → In Treatment → Completed. Cards = patient + active phase, severity dot, assigned doctor.
- **Design** — columns: Awaiting Brief → In Design → Internal Review → Client Review → Approved → Production Ready. Cards = production job in design stages.
- **Production** — columns: Queued → Setup → Cut/Trim → Polish → QC → Ready. Cards = production_job.
- **Dispatch** — columns: Ready → Packed → Shipped → Delivered → Returned.

Implementation:
- Each lane reads from a `kanban_view` typed config (lane id, source query, status field, allowed transitions, permission gates).
- Drag-and-drop calls a single `applyTransition(viewId, cardId, fromCol, toCol)` helper that:
  1. Calls `has_permission(user, module, 'edit'/'approve')` server-side.
  2. Persists the status change.
  3. Writes `audit_logs` + `state_change` + recipient `notifications` (already wired via `log_state_change` SECURITY DEFINER fn).
- Cards render **relational context chips** (patient, doctor, clinic, case_request, invoice) — clicking any chip opens the existing `RelationalPreviewDrawer` so users keep flow.
- Mobile: lane switcher collapses into a `<Select>`, columns become a horizontal snap-scroll (one column visible at a time, status dots above to indicate position).

### C. Unified Action Center (`/inbox` evolves)

`/inbox` becomes the single landing page for "things waiting on me":
```text
 ┌── Tabs ─────────────────────────────────────────────┐
 │  All • Approvals • Comments • Mentions • Assigned   │
 │  • Escalations • Quick Captures                     │
 ├──────────────────────────────────────────────────────┤
 │ ⚑ Plan #PL-204 awaiting your approval               │
 │   Mehta · Crown 24 · Doctor Patel · 2h              │
 │   [Open] [Approve] [Reject] [Comment ▾]             │
 ├──────────────────────────────────────────────────────┤
 │ ✉ New remark on Phase "Aligners – Refinement"       │
 │ ▣ Job #PJ-58 escalated — overdue by 3 days          │
 └──────────────────────────────────────────────────────┘
```
- Aggregator query unions: pending plan approvals, unread mentions in `plan_remarks` / `communications`, overdue tasks, agent_alerts, quick_captures pending, production jobs assigned to me, invoices awaiting approval.
- Inline actions invoke the same APIs the source pages use; success → row dims and animates out.
- Permission-aware: only items the user has `view` access to appear; only items with `approve`/`edit` permissions show those buttons.

### D. Searchable structured context

Two-layer approach:

1. **`searchable_index`** materialised view (refreshed by trigger) covering: case_requests, case_request_items, treatment_plans, plan_sections, clinical_findings, clinical_notes, production_jobs, invoices, communications, tasks. Columns: `entity_type, entity_id, patient_id, title, body_tsv, tags[], teeth[], parameters jsonb, status, created_at, owner_ids[]`.
2. **Global Search page** (`/search`, also opened by ⌘K hub):
   - Free-text + filters: entity type, status, doctor, clinic, tags, teeth (multi-select using PalmerToothGrid in compact mode), date range, parameter key/value (e.g. "shade=A2").
   - "Find similar" button on any record → seeds filters with that record's tags/teeth/params.
   - Results render as relational cards with the same context chips used elsewhere.
   - Saved searches per user (persisted in `user_saved_searches`).
   - Export results (CSV/JSON) gated by `assets.export` / module-level `export` permission.

### E. Admin export workspace (CSV + JSON, relationship-preserving)

New `/admin/exports` (admin + `administer` permission only):
- One row per dataset: CRM entities, presets, invoices, billing items, receipts, expenses, financial ledger, production jobs, dispatch shipments, communications, audit logs, patients, plans, case requests + items, assets metadata.
- Each row offers **CSV** (flat) + **JSON** (with `_links` block listing referenced ids of related rows so a JSON pack can be re-imported) and optionally **ZIP-with-assets** (downloads file urls + manifest).
- "Full backup" button → builds a single ZIP containing every dataset JSON + assets manifest + checksum file. Built client-side via streaming JSZip (lazy load) to avoid edge-function timeouts.
- Every export writes `audit_logs (action='export', target_type=dataset, details=row_count)`.

### F. Relational chips & navigation polish

- Every Kanban card, action-center row, search result, and existing list/table row already includes context chips (patient, doctor, invoice). We standardise the chip component (`<RelationalChip type="patient" id="…">`) so:
  - hover → preview popover (uses existing `RelationalPreviewDrawer` logic in popover mode);
  - click → drawer;
  - shift-click → opens in new tab;
  - long-press on mobile → drawer;
  - chips are **searchable tokens** in global search (clicking a chip from results re-filters by it).
- Case-request items render a chip per `request_type` so admins can filter the kanban / search / action-center down to a single service.

### G. Mobile dental chart — quadrant-grouped layout

At `< 480px` viewports `PalmerToothGrid` switches to **2×2 quadrant cards**:
```text
 ┌── Upper Right (Q1) ──┐  ┌── Upper Left (Q2) ──┐
 │  18 17 16 15 14      │  │  21 22 23 24 25     │
 │  13 12 11            │  │            26 27 28 │
 └──────────────────────┘  └─────────────────────┘
 ┌── Lower Right (Q4) ──┐  ┌── Lower Left (Q3) ──┐
 │  48 47 46 45 44      │  │  31 32 33 34 35     │
 │  43 42 41            │  │            36 37 38 │
 └──────────────────────┘  └─────────────────────┘
 [ Anterior all ]  [ Posterior all ]  [ Clear ]
```
- Each card collapsible (tap header to expand a single quadrant for finer touch targets).
- ≥480px keeps current flat layout (no regression).
- Used by Clinical Workflow, Case Request, and any future module — single source.

### H. Audit log & notification coverage sweep

Every new mutation goes through one helper (`mutateWithAudit`) that:
1. Performs the write,
2. Writes `audit_logs` with `module/action`,
3. Calls `notifyRecipients(entity, event)` to push to subscribed users + Action Center.

We retro-fit this helper to: permission overrides save, kanban transitions, action-center inline approvals, search-result bulk actions, exports, and bulk assignments.

---

### Implementation batches

**Batch 1 — Permission schema + backwards-compat seeder + `usePermissions`**
DB: `permissions`, `role_permissions`, `user_permission_overrides`, `has_permission()`, seed rows mirroring `App.tsx` defaults. Hook + `<Can>` guard. `ProtectedRoute.requirePermission`. No UI exposure yet.

**Batch 2 — Permission Matrix UI in Team Management**
Per-user dialog with role-default loader, tri-state cells, diff summary, audit logging. Bulk apply preset templates.

**Batch 3 — Action Center (`/inbox` rebuild)**
Aggregated query, tabbed view, inline actions, permission gating, mobile layout.

**Batch 4 — Workflow Kanban lanes (Clinical, Design, Production, Dispatch)**
Lane config registry, mobile snap-scroll, transition helper with permission + audit + notifications, relational chips.

**Batch 5 — Searchable index + Global Search page**
Materialised view + triggers, `/search` UI with filters and "find similar", saved searches, permission-scoped results.

**Batch 6 — Admin export workspace + ZIP backup**
`/admin/exports` page, per-dataset CSV/JSON/ZIP, audit logging on each export, full-backup builder.

**Batch 7 — Mobile chart quadrants + chip standardisation polish**
PalmerToothGrid responsive variant, `<RelationalChip>` consolidation, hover/long-press preview, kanban + search integration.

**Batch 8 — Audit/notification sweep + verification pass**
Wrap remaining mutations in `mutateWithAudit`. Verify permission paths via impersonation. Smoke test on 390px + 1366px.

### Risks & mitigations
| Risk | Mitigation |
|---|---|
| RLS regressions if `has_permission` mis-seeded | Seeder is additive only; legacy role-based RLS stays in place; new policies use `OR has_permission(...)` |
| Performance of aggregated Action Center query | Single `RPC action_center_feed(_user)` returning JSON; cursor-paginated; cached for 30 s |
| Search MV refresh cost | Per-table `AFTER INSERT/UPDATE` trigger updates row only for the changed entity; no full refresh |
| Export ZIP browser memory limits | Stream via JSZip + FileSystem-Access API where supported, fallback to per-dataset downloads |
| Permission matrix overwhelming admins | Templates ("Clinic-only viewer", "Lab production lead", "Accounts read-only") with one-click apply |
| Mobile quadrant change confusing existing users | Toggle in user profile preferences "Compact/Quadrant chart on mobile" — default Quadrant only on `<480px` |

### Verification
- New user → assign role "doctor" → matrix auto-loads doctor defaults → grant `invoicing.view` → user can now open Billing list (formerly redirected). Audit log records grant.
- `/inbox` shows 5 cards: 1 plan-approval, 2 mentions, 1 escalation, 1 quick capture. Approve plan inline → notification sent to author, audit logged, card disappears.
- `/kanban?lane=production` opens 6-column board for production role; designer sees only design-related columns; admin sees all four lanes via tabs.
- `/search?text=A2&teeth=14,15` returns case_request_items with shade A2 on those teeth, plus matching plans, production jobs, and a "Find similar" button on each.
- `/admin/exports` → click "Full backup" → ZIP downloads containing every dataset JSON + asset manifest. Audit log shows the export with row counts.
- Mobile 390px: chart shows 4 quadrant cards, each tappable; existing flat layout still renders ≥480px.
- Existing plans/cases/aligners kanbans + Audit Logs page work unchanged.

