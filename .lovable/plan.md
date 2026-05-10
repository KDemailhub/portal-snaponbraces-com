# Production-readiness sequence

Each batch is independently approvable + verifiable. Don't merge two batches in one push — that's how regressions creep in.

## P0 — Financial integrity & relational closure (in progress)

### Step 1 — Service-layer migration (7 surfaces)
- [x] **Billing.tsx** — invoice/receipt/expense → `services/billing.ts`
- [x] **BillingList.tsx** — soft-delete invoice → `services/billing.softDeleteInvoice`
- [x] **DispatchDashboard.tsx** — shipment + job stage → `services/production.{createShipment,updateShipment,updateProductionJob}` (emits `shipment.created`, `shipment.delivered`, `job.stage_changed`)
- [x] **WorkOrderDetail.tsx** — case status + invoice generate → `services/production.updateCaseStatus` + `services/billing.createInvoice`
- [x] **ProcedureExecution.tsx** — procedure create/status → `services/clinical.{createProcedureRecord,updateProcedureStatus}`
- [ ] **PlanEditor.tsx** (9 mutations) — needs treatment_plans / treatment_plan_options / phases service surface; high-risk, deferred for dedicated batch
- [ ] **PatientDetail.tsx** (20 mutations) — touches patients / case_requests / appointments / treatment_plans / progress_photos / consents / etc.; needs split per-table planning

### Step 2 — Auto-invoice on dispatch (deferred)
- New reaction `auto_invoice_on_dispatch` registered in `event_reactions`
- Trigger: `job.stage_changed` with `new_stage = ready_dispatch`
- Action: SECURITY DEFINER fn → `services/billing.createInvoice`-equivalent

### Step 3 — Ledger recompute trigger (deferred)
- DB trigger on receipts insert/delete + invoices update → recompute patient ledger on void/refund.

### Step 4 — Org-level currency lock (deferred)
- `org_settings.default_currency`; non-admin can't override.

## P0.5 — Email infrastructure (DONE)
- Sender domain `notify.portal.snaponbraces.in` verified ✅
- Deployed: `auth-email-hook`, `send-transactional-email`, `handle-email-unsubscribe`, `handle-email-suppression`, `process-email-queue`
- 18+ transactional templates already exist in `_shared/transactional-email-templates/`

## P1 — Security cleanup (mostly DONE)
- [x] Revoke EXECUTE from `anon` on all SECURITY DEFINER fns; explicit allow-list for public token flows (booking/portal/consent/capture).
- [x] Revoke EXECUTE from `authenticated` on internal trigger/cron/email-queue helpers (`tg_*`, `auto_*`, `emit_*`, `handle_*`, `link_*`, `enforce_signup_gate`, email-queue RPCs, `claim_pending_events`).
- [x] Rate-limit `quick_captures` inserts via `check_quick_capture_rate` (20/min/user) in RLS WITH CHECK.
- [ ] Move `pg_net` + `pg_trgm` out of `public` schema — DEFERRED (pg_trgm GIN indexes embed schema-qualified opclass; needs index rebuild plan).
- Linter: 114 → 69 warnings remaining; remainder are intentional (anon-callable public flows + authenticated-callable RPCs the agent classifies as informational).

## P2 — UX consolidation (todo)
- Single `/inbox` route with tabbed state
- Single `<RoleDashboard>` shell + widget registry
- Single nav source; sidebar entry for `/admin/share-audit`; density toggle in Profile

## P3 — Quality & docs (todo)
- Vitest specs for every `services/*` mutation
- Playwright role-journey smoke
- Re-enable `e2e-lifecycle-harness` cron
- Real README + architecture diagram

## Verification gates between batches
1. `node scripts/lint-project-surfaces.mjs` — must pass for migrated surfaces.
2. Open preview, walk surface's primary action, confirm `domain_events` row appears.
3. `supabase--linter` — no new warnings.
