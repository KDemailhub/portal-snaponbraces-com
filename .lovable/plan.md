# Production-readiness sequence

Each batch is independently approvable + verifiable. Don't merge two batches in one push — that's how regressions creep in.

## P0 — Financial integrity & relational closure (in progress)

### Step 1 — Service-layer migration (7 surfaces) ◀ in progress
- [x] **Billing.tsx** — invoice create/update/delete, receipt, expense now route through `services/billing.ts`. Each emits `invoice.*` / `receipt.*` / `expense.*` domain events. Surface lint clean.
- [ ] BillingList.tsx (1 mutation)
- [ ] DispatchDashboard.tsx (3)
- [ ] WorkOrderDetail.tsx (2)
- [ ] ProcedureExecution.tsx (2)
- [ ] PlanEditor.tsx (9)
- [ ] PatientDetail.tsx (20)

### Step 2 — Auto-invoice on dispatch
- New reaction `auto_invoice_on_dispatch` registered in `event_reactions`
- Trigger: `job.stage_changed` with `new_stage = ready_dispatch`
- Action: call `services/billing.createInvoice` server-side (via SECURITY DEFINER fn) with line items derived from production_jobs
- "Generate Invoice" CTA on WorkOrderDetail when stage ≥ ready_dispatch

### Step 3 — Ledger recompute trigger
- DB trigger on receipts insert/delete + invoices update → recompute `patient_ledger_view` (or materialised view) so void/refund flows are correct.

### Step 4 — Org-level currency lock
- `org_settings` table or `app_meta` row with `default_currency`
- Billing/Expenses default to org currency; non-admin can't override.

## P1 — Security cleanup
- Revoke EXECUTE on SECURITY DEFINER functions from `anon` (2 critical, then audit the other 110 warnings)
- Move pg extensions out of `public` schema
- Rate-limit `quick_captures` insert (RPC with 60s/user window)

## P2 — UX consolidation
- Single `/inbox` route with tabbed state (collapse `/inbox/next`, `/inbox/all`)
- Single `<RoleDashboard>` shell + widget registry; delete 4 dashboard files
- Single nav source (`nav-catalogue.ts`) — Sidebar / MoreDrawer / CommandPalette / BottomNav read from it
- Sidebar entry for `/admin/share-audit`
- Density toggle in Profile

## P3 — Quality & docs
- Vitest specs for every `services/*` mutation
- Playwright smoke for the 12 role journeys (use `docs/role-journeys.md` table as fixtures)
- Re-enable `e2e-lifecycle-harness` on cron
- Real README with architecture diagram + 6 invariants

## Verification gates between batches

After each step:
1. `node scripts/lint-project-surfaces.mjs` — must pass for surfaces being migrated.
2. Open preview, walk the surface's primary action, confirm domain_events row appears + reaction fires.
3. Check Supabase linter (`supabase--linter`) — no new warnings.
