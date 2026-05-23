## Goal

Take the app from "feature-complete" to "production-ready" by closing the last deferred items, doing a full cross-module wiring audit, and verifying end-to-end flows with zero runtime errors. Email domain configuration is explicitly out of scope (user will do it later in another workspace).

## Scope (in waves, executed sequentially in build mode)

### Wave 7.1 — Static health pass
- Run TypeScript build, ESLint, `lint-notification-coverage`, `lint-project-surfaces`, Supabase linter, and dependency scan.
- Fix every blocking error; downgrade or document every warning.
- Re-run until clean.

### Wave 7.2 — Cursor pagination (last Wave 5 item)
- Add a tiny `useCursorList(table, opts)` hook on top of `capped()` (range-based, 200/page, "Load more" button).
- Apply only to pages where `[query-cap]` warning could realistically fire in a live tenant: `BillingList`, `ReceiptsList`, `SubmittedCases`, `ExpensesList`, `Inventory`, `AuditLogs`, `Notifications`.
- Keep current default ordering; preserve filters.

### Wave 7.3 — Full E2E wiring audit
Walk each role's primary journey and verify every link, button, mutation, realtime channel, and notification fires correctly. Roles: admin, doctor, coordinator, production, designer (lab), dispatch, accounts, sales, customer_agent, clinic, user, patient.

For each role, verify:
1. Login → landing surface renders with no console errors.
2. Sidebar/BottomNav: every item routes to an existing page with data (or proper EmptyState).
3. Primary CRUD path works (create → edit → state-change → audit log → notification).
4. RBAC: pages they shouldn't see redirect to `/`.
5. Relational badges (CasePulse, RelationalPreviewDrawer, Network) only show modules they can access.
6. Realtime: at least one channel subscribes and cleans up.

Findings logged in `docs/wiring-report.md` (append a "v2 — production sweep" section). Any bug found is fixed in the same pass.

### Wave 7.4 — Cross-module integrity checks
Verify every cross-module link still wires correctly:
- Case conversion → production job → device lot → invoice → receipt → ledger.
- Treatment plan → phases → appointments → procedure execution → clinical findings.
- Journey steps → inbox → notifications → audit logs → state-change events.
- Booking link → public booking → appointment → change request → decide → notification.
- Share links (plan/phase/journey) → public read-only views still render under RLS.
- Entity links graph (CaseNetwork + GlobalNetwork) matches DB truth.

Spot-check via `supabase--read_query` that each FK chain has live demo data and no orphans (the Data Quality console covers most of this — re-run and resolve every finding).

### Wave 7.5 — Runtime smoke test
Using the browser tool against the live preview:
1. Sign in as `inkd@kdx.8shield.net` (admin).
2. Walk top 15 routes (Hub, Inbox, Schedule, CRM, Projects, Patient detail tabs, Plan editor, Production list+kanban, Billing, Receipts, Expenses, Inventory, Network, Data Quality, Settings).
3. Capture console + network for each; fix any error surfaced.
4. Repeat abbreviated walk for `dr.demo` (doctor) and `lab.demo` (designer) to confirm RBAC paths.

### Wave 7.6 — Production hygiene
- Strip stray `console.log` from `src/` (keep `console.warn`/`error` and the dev-only `[query-cap]`).
- Verify no `TODO`/`FIXME` blockers in critical paths (services/, hooks/auth, edge functions).
- Confirm all SECURITY DEFINER fns still have correct EXECUTE grants after any new migrations.
- Confirm `manifest.json`, robots, viewport, SEO meta on `index.html`, and PWA icons are correct.
- Confirm ErrorBoundary + RouteErrorBoundary catch a forced throw on a test route, then remove the test route.

### Wave 7.7 — Closeout
- Update `.lovable/plan.md` with Wave 7 summary.
- Update `docs/handoff.md` with the production checklist (what was verified, what's left for ops: email domain config, custom domain, monitoring thresholds).
- Final Supabase linter + TypeScript build green.

## Out of scope
- Email domain / auth-email templates (user will configure in another workspace).
- New features beyond bug fixes uncovered during the audit.
- Visual redesign — only fixes for broken layouts surfaced by the smoke test.

## Technical notes
- All DB changes go through `supabase--migration`. No edits to read-only files.
- Edge function changes get redeployed via `supabase--deploy_edge_functions`.
- Cursor pagination uses Postgrest `.range(from, to)` — no schema changes needed.
- Bug fixes are surgical; full rewrites only if a file is fundamentally broken.

## Deliverables
1. Zero TypeScript errors, zero ESLint errors, zero Supabase linter errors related to our code.
2. Every role's primary journey verified end-to-end and documented.
3. `docs/wiring-report.md` v2 + `docs/handoff.md` production checklist.
4. Plan file updated; closeout note added.
