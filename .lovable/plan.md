## What the audit found

Estimates are stored as `invoices` rows with `type = 'estimate'`. Only the Billing list filters them out. Everywhere else they are silently counted and drawn as if they were real invoices, and once an estimate converts, the same money exists twice.

### Confirmed gaps (each verified in code)

**A. Estimates leak into invoice surfaces (double counting)**
- `CRMHub.tsx:164` — linked-invoices panel, no `type` filter
- `CaseGraph.tsx:71` — feeds invoice total / balance-due KPIs
- `RelationshipNetwork.tsx:100` and `WorkspaceForceGraph.tsx:92` — estimates drawn as ordinary billing nodes, routed to `/billing/:id`
- `PatientDetail.tsx:1767` — billing tab filters only `draft`, so sent/approved estimates show as invoices and inflate the outstanding badge (`:971`)
- `PatientLedger.tsx:106` — inflates the Invoices count badge
- `FinancialDashboard.tsx:62` — non-draft estimates counted in top-line revenue
- Only correct today: `BillingList.tsx:135`

**B. Estimate ↔ invoice link is invisible**
`invoices.parent_invoice_id` is used by `services/estimates.ts` but never drawn as an edge in any graph/network view, and there is no `'estimate'` entity type in `useRelationalNav.tsx:3` / `RelationalChip.tsx:24-46`, so an estimate chip resolves to the invoice route.

**C. Registries missing the new commerce modules**
`estimates` / `storefront` exist in `nav-catalogue.ts:51-56` but are absent from `route-resolver.ts`, `intent-registry.ts`, `project-surface-registry.ts`, `query-keys.ts`, `role-modules.ts`, `permission-resources.ts`.

**D. Storefront / Estimates permission tiering is coarse**
`App.tsx:301-320` guards them with `allowedRoles` only — no `moduleAccess` read/full tiers (Billing has them at `:285`), and no in-page edit/delete gating like `billing-permissions.ts` gives `BillingList`.

**E. Emitted domain events with no reaction row**
`treatment_plan.completed`, `booking_link.minted`, `booking_link.revoked`, `booking_request.received/<status>`, `appointment.change_requested/change_<status>`. Also `event_reactions` has no `estimate.*` rows, and `estimate-decide` emits `invoice.created` rather than `estimate.approved/rejected` that the notification templates expect.

**F. Seven list pages render no relational chips**
`Inventory`, `VendorPerformance`, `WorkOrderDetail`, `DispatchDashboard`, `AppointmentCalendar`, `ProductionDashboard`, `Tools`.

## Plan (single pass, low risk, no schema churn)

**1. One shared estimate filter, applied everywhere**
Add `EXCLUDE_ESTIMATES` helper in `src/lib/invoice-lines.ts` (or a small `src/lib/invoice-scope.ts`) and apply the same `.or('type.is.null,type.neq.estimate')` used by BillingList to: CRMHub, CaseGraph, RelationshipNetwork, WorkspaceForceGraph, PatientLedger, FinancialDashboard, and the PatientDetail billing-tab render filter. This alone fixes the revenue/badge double counting.

**2. Make estimates first-class instead of hidden**
- Add `'estimate'` to `EntityType`, with `FileText` icon and route `/billing/estimate/:id` in `RelationalChip`.
- PatientDetail billing tab: a small "Estimates" subsection listing that project's estimates with stage badge + chip to the converted invoice (reusing `estimateStage` / `isEstimateLocked`), so removing them from the invoice list loses nothing.
- WorkspaceForceGraph / RelationshipNetwork: render estimates as a distinct node kind and draw the `parent_invoice_id` edge estimate → invoice.

**3. Register the modules**
Add `estimates` + `storefront` keys to `route-resolver.ts`, `role-modules.ts` MATRIX, `permission-resources.ts` (`invoicing.estimate.*`, `catalog.*`), `project-surface-registry.ts`, and a `qk.estimates` namespace in `query-keys.ts`. Add a `create_estimate` intent mirroring `create_invoice`.

**4. Tier the guards**
Give the storefront/estimate routes the same `moduleAccess` map Billing uses, and gate create/edit/delete inside `EstimatesList`, `EstimateBuilder`, `Storefront` through `billing-permissions` helpers (extended with `canEditEstimate` / `canManageCatalog`).

**5. Close the event gaps**
- Emit `estimate.approved` / `estimate.rejected` from `estimate-decide` alongside the existing `invoice.created`, so the already-seeded notification templates actually fire.
- Migration adding `event_reactions` rows for the seven unreacted event types (notification-only reactions — no new side effects), so booking-link, booking-request, appointment-change and plan-completion events stop dead-ending.

**6. Chips on the seven bare pages**
Add `RelationalChip`/`OwnerChips` to Inventory, VendorPerformance, WorkOrderDetail, DispatchDashboard, AppointmentCalendar, ProductionDashboard, Tools where the record already carries a patient / job / invoice / vendor id — presentation only, no query changes.

## Deliberately not doing
- No new tables or columns; everything reuses `invoices.type` and `parent_invoice_id`.
- No nav-catalogue entries for `/admin/*`, `/kiosk`, `/inbox`, `/tools` — those are reachable by design and adding them would noise up global search. Say the word if you want them searchable.
- No changes to public share routes (`PublicEstimate` is correctly unguarded).

## Verification
Typecheck, the existing vitest suite, plus a Playwright pass over Financial Dashboard, Patient Detail billing tab, Estimates register and the workspace graph to confirm totals drop to the correct figure and no dangling graph nodes appear.

## Two things worth your call
1. Once estimates are excluded from revenue, the Financial Dashboard top-line will **drop** — that is the correct number, but it will look like a regression. Fine?
2. Should an approved estimate stay visible in the Billing list as a read-only "converted" row, or live only in the Estimates register with a chip to its invoice? Plan assumes the latter.
