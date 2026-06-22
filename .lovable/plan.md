## 1. Universal "Last 10 events" activity feed

**Goal.** Below the existing widget/common section of every role landing page (CommandHub, DoctorDashboard, ClientDashboard, ProductionDashboard, DispatchDashboard, FinancialDashboard, UserDashboard, PatientPortal), render a single two-column feed of the most recent 10 events the current user is allowed to see.

**Source.** A single React component `<RecentActivityFeed />` driven by the existing `domain_events` table (already universal — case conversion, plan publish, clinical, financial, communications, appointments, expenses all emit through `emit_event`). RLS on `domain_events` already scopes by `patient_id` via `can_access_patient`, so the feed is automatically role/permission-correct without a new policy.

**Query.**
- `select * from domain_events order by occurred_at desc limit 30` (over-fetch so column balancing still yields 10 after permission/dedup filtering).
- Client-side filter by `usePermissions().can(resource, 'view')` mapped per event_type (e.g. `invoice.*` → `invoicing`, `plan.published` → `clinical`, `appointment.*` → `scheduling`, `expense.*` → `finance`, `communication.*` → `communications`, `production.*` → `production`).
- Realtime: subscribe to `INSERT` on `domain_events` (already in `supabase_realtime`) and prepend.

**Rendering.**
- Two columns, 5 rows each on `lg+`, single column on mobile.
- Each row: icon by event family, one-line title (e.g. "Plan published — Asha S."), relative time (DD/MM/YYYY HH:mm on hover), clickable → routes via existing `route-resolver` using `patient_id` / `entity_id`.
- Empty state: "Nothing yet — activity will appear here."

**Mount points.** Add `<RecentActivityFeed />` once at the bottom of each dashboard page, after existing sections. No layout overhaul.

## 2. Notifications: plan-publish + parity

**Audit.** Walk `state-change.ts`, `notifications.ts`, and `treatment-plans` service. Confirm:
- `plan.published` event is emitted (it is — case-conversion + plan editor publish path).
- A row is also inserted into `notifications` for the assigned doctor + project followers. **Gap if missing → add an `event_reactions` row** so the existing event-dispatcher writes a notification on `plan.published`.
- Same audit for `plan.remark_added`, `case.converted`, `production.stage_advanced`, `invoice.paid`, `appointment.changed`.

**Output.** A one-row addition to `event_reactions` per missing event_type, mapped to a `notification_templates` row. No code change beyond the seed; dispatcher already handles the rest.

## 3. GlobalNetwork → force-directed "INEO Connect" style

Replace the current radial-rings SVG with a force-directed graph.

- New component `<ForceGraph />` using `d3-force` (already available via existing graph code, otherwise `bun add d3-force`). Nodes: Projects, Clinics, Labs, Doctors, Production jobs, Invoices, Inventory lots, Inbox items. Edges: derived from `entity_links` + foreign keys (`patient_id`, `case_request_id`, `clinic_id`, etc.).
- Center anchor = "Workspace"; nodes drift outward; drag pins a node, double-click unpins.
- Same permission gates as today (`usePermissions`). Same RLS-bound data fetches.
- Search filter dims unmatched nodes (keeps edges visible).
- Toolbar: zoom +/–, fit, labels on/off, ring-mode toggle (keeps legacy view available for one release).

## 4. CaseNetwork invoices grouped per case_request

Current behaviour: `RelationshipNetwork` for a patient fetches all `invoices WHERE patient_id = ?`. That's correct per the "patient_id = project_id" memory, but feels wrong when a project spans multiple `case_requests` (advance vs final, or two distinct cases).

Fix:
- Join `invoices.case_request_id` into the fetch.
- Add a `commercial` sub-cluster per `case_request_id` in `RelationshipNetwork`: invoices for the same case share a parent "Case #INK-…" node; invoices with `case_request_id IS NULL` go under a "General" cluster.
- No data is hidden; the user still sees every invoice, just visually grouped.

## 5. Cross-wiring verification

After the above lands, run a quick pass:
- `domain_events` rows exist for every cross-module action (plan publish, invoice create/pay, appointment create/change, expense create, production stage advance, communication insert). Patch any emit gap.
- `notifications` rows raised for every event reachable by `event_reactions`.
- `RecentActivityFeed` renders for every role without RLS errors (spot-check via Playwright using the existing role-impersonation flow).
- `RelationshipNetwork` and the new `ForceGraph` both filter strictly by RLS-readable rows.

## Technical notes

- No schema changes required for items 1, 3, 4. Item 2 is data-only inserts into `event_reactions` / `notification_templates` (use the insert tool, not migrations).
- Realtime already publishes `domain_events`, `notifications`, `invoices`, `patients`, `production_jobs` — no publication change needed.
- New file: `src/components/feed/RecentActivityFeed.tsx`.
- New file: `src/components/network/ForceGraph.tsx`; `GlobalNetwork.tsx` switches to it (keep old as `GlobalNetworkRadial.tsx` for one release behind a feature flag).
- Edit: `src/components/network/RelationshipNetwork.tsx` to add `case_request_id` clustering.
- Edit: 7 dashboard pages to mount the feed.

## Out of scope

- No RLS changes (existing `domain_events` + `can_access_patient` already enforce per-role visibility).
- No notification UI changes beyond ensuring plan-publish events surface there.
- No removal of the existing radial network — kept behind a flag for rollback.

Confirm and I'll implement.