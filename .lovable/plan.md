# Fix billing crashes + RBAC role dashboard

## 1. Fix the runtime error on /billing/expenses (and siblings)

**Root cause:** Several billing surfaces call `.toFixed(2)` directly on values that can be `null`/`undefined` from the database (receipts created via legacy paths, partially-filled drafts, expenses imported from line items). When any row has a missing amount, the whole route blows up and `RouteErrorBoundary` shows the "This screen hit an error" card.

Hot spots already identified:
- `src/pages/Billing.tsx` — `r.amount.toFixed(2)`, `e.amount.toFixed(2)`, `item.rate.toFixed(2)`, `taxableAmt.toFixed(2)`, `totals.*.toFixed(2)` on the receipt/expense panels and PDF view.
- `src/pages/WorkOrderDetail.tsx` — `linkedInvoice.amount_usd?.toFixed(2)` (chained, but `balance_due` not guarded).
- `src/pages/ExpensesList.tsx` — line-item subtotal/baseAmount inside the dialog.

**Fix approach (single sweep):**
1. Route every currency render through the existing `formatMoney(value, currency)` helper in `src/lib/money.ts` (already null-safe — returns `—`).
2. For non-currency `.toFixed()` (file sizes, IPR mm, tooth movement) wrap with `Number(x ?? 0)` or guard with a null check.
3. Add a tiny `safeNum(x, fallback=0)` helper in `src/lib/money.ts` for the few places that need an inline number, so we never call `.toFixed` on a possibly-undefined value again.
4. Add a lightweight ESLint rule (or the existing `scripts/lint-project-surfaces.mjs`) check that flags `.toFixed(` calls outside `src/lib/money.ts`/`src/components/FilePreviewModal.tsx` to keep this from regressing.

## 2. Confirm relational navigation & wiring is intact

Spot-check across the app (no behavior changes unless something is broken):
- `RelationalChip` targets resolve for: patient ↔ invoice ↔ receipt ↔ expense ↔ phase ↔ plan ↔ case ↔ production_job ↔ shipment.
- `RelationalPreviewDrawer` renders all entity types referenced by `useRelationalNav` (`patient | invoice | case | plan | workorder | remark | production_job | finding | treatment_option`). Add any missing entity handlers that surfaces already navigate to (notably `expense`, `receipt`, `appointment`).
- `CreateInvoiceFromPlanButton` / `CreateInvoiceFromJobButton` propagate `patientId, phaseId, planId, planOptionId, procedureIds`.
- Booking flow (just shipped): companion → BookingCalendarPanel → request submit → appointment record. Smoke-test on the preview.
- `useNavCounts`, `useInbox`, `useViewProjection` all reachable for the current role without 401/RLS errors.

Deliverable: a short audit note in `.lovable/plan.md` listing any broken chips found and the one-line fix per chip. No structural refactor unless a chip is dead.

## 3. RBAC-aware Role Dashboard

Goal: each role lands on a dashboard that surfaces *their* situation across modules, driven by `useRole` + `useViewProjection` + `useInbox`, with cards gated by `Can` / `usePermissions`.

### Routing
- Keep `/` → `RoleHome` (already routes by role) as the entry, but rebuild its body as a single `RoleDashboard` component with role-specific section composition instead of separate full pages where appropriate.
- Keep existing role pages (`DoctorDashboard`, `DispatchDashboard`, `ClientDashboard`, `ProductionDashboard`, `FinancialDashboard`, `UserDashboard`) but refactor them to consume the new shared section components — no duplicated KPI fetching.

### Shared building blocks (new, in `src/components/dashboard/`)
- `KpiTile` — count + delta + deep-link.
- `InboxPreview` — top 5 from `useInbox`, "View all" → `/inbox`.
- `MyQueue` — role-scoped task list (e.g. doctor: pending findings/consents; production: active jobs; accounts: overdue invoices).
- `RecentActivity` — domain_events stream filtered by role scope.
- `QuickActions` — role-specific CTAs (new case, new invoice, new appointment, scan QR…). Each gated by `usePermissions`.
- `ModuleHealthStrip` — small status pills (Production, Billing, Appointments, Inbox) using `useViewProjection` counts.

### Per-role compositions

| Role | KPIs | Queues / Sections |
|------|------|-------------------|
| admin | open_alerts, overdue_invoices, active_jobs, upcoming_24h, pending_consents | All sections + agent pulse + audit feed |
| doctor | pending_findings, upcoming_24h, pending_consents | My patients today · Plans awaiting approval · Consents pending · Inbox |
| coordinator | upcoming_24h, pending_consents, active_jobs | Today's appointments · New cases · Booking requests · Inbox |
| production | active_jobs, overdue_jobs | My jobs by stage · Lot status · Vendor orders · Dispatch handoff |
| designer | active_jobs (design lane) | My design queue · Stage strip · Pending QC |
| dispatch | overdue_jobs (ready for shipment), shipments today | Ready-to-ship · In-transit · Returns |
| accounts | overdue_invoices, drafts, this-month revenue | Overdue invoices · Pending receipts · Expense approvals · Ledger snapshot |
| sales | open leads, conversions, MTD revenue (their pipeline) | My leads · Recent quotes · Won/lost |
| customer_agent | open conversations, booking requests | Booking requests · Inbox · Patient comm threads |
| lab | active_jobs from lab's clinics, overdue | Job board (their company scope) · New incoming cases |
| clinic | their patients in flight, upcoming appts | Roster · Today · Plans pending · Invoices outstanding (read-only) |
| doctor (external) | their plans, pending consents from their patients | Plans · Patients · Consents |
| user (default) | their inbox count | Inbox · Recently viewed · My open tabs |

### Data sources (no new tables)
- `dashboard_counts` RPC (extend with: `monthly_revenue`, `open_booking_requests`, `ready_to_ship`, `my_design_queue`, `my_active_jobs`).
- `get_my_inbox` (already RLS-scoped).
- `domain_events` for activity stream.
- All existing list endpoints for "View all" deep links.

If new aggregates are needed in `dashboard_counts`, extend the existing SECURITY INVOKER function so RLS still scopes per role — no new RLS surface.

### Permissions
- All cards wrapped in `<Can resource=… action=view>`; no role hard-coding in JSX.
- `useModuleAccess` decides which Quick Actions render (e.g. accounts can't open production board).

### Mobile
- Dashboard is a vertical stack of cards on `<md`; 2-col grid on `md`; 3-col on `lg`.
- KPI tiles collapse into a horizontal scroller on small screens.

## Technical sequencing

1. **Hotfix toFixed** (small, safe, ship first). Verify on preview.
2. **Relational nav audit** (read-only, list issues, fix any dead chips).
3. **Extend `dashboard_counts` RPC** with the few new aggregates needed.
4. **Build shared dashboard primitives** in `src/components/dashboard/`.
5. **Refactor `RoleHome` + per-role pages** to compose those primitives.
6. **Smoke test each role** via the role switcher (`RoleSwitcher`).

## Out of scope
- No DB schema changes beyond extending one RPC.
- No changes to auth/RBAC model (uses existing `user_roles` + `has_role`).
- No new modules; only surfacing existing data better.
