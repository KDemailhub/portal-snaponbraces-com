

# Comprehensive Application Audit & Enhancement Plan

## Issues Found

### 1. Navigation Gaps
- **Finance Dashboard missing from Sidebar** — `/finance` route exists but has no nav link in Sidebar.tsx or MoreDrawer.tsx
- **CRM link admin-only** in Sidebar — should show for `sales`, `customer_agent`, `coordinator` per route config
- **Audit Logs link admin-only** in Sidebar — route allows 6 staff roles but nav only shows for admin
- **MoreDrawer incomplete** — missing Production, Dispatch, Inventory, Finance, CRM, Assets, Expenses, Receipts links; no role-based filtering for settings links
- **BottomNav missing role-aware links** — production/dispatch staff get no quick access to their modules on mobile

### 2. Share Links Issue
- Share links (`/journey/:token`, `/report/:token`, `/phase/:token`) call `get-shared-report` edge function. The function may have stale deployment or CORS issues. Need to verify and redeploy.
- Sidebar plan links go to `/plan/:id` which is `requireAdmin` — non-admin users clicking plan names get redirected to `/`. Should allow coordinator read access.

### 3. Missing List/Grid Toggle + Search/Sort/Filter
- **Inventory** — no search, no list/grid toggle, no sort
- **ProductionPipeline** — no search by job ID or patient name
- **ProductionDashboard** — no search/filter/sort
- **DispatchDashboard** — has search + status filter but no list/grid toggle
- **GlobalKanban** — has search but no list view option
- **BillingList** — has filters but no grid view
- **ExpensesList/ReceiptsList** — need search/sort

### 4. Relational Navigation Gaps
- **Settings entity rename** — renaming a clinic/lab/doctor/company in Settings doesn't cascade to `patients`, `case_requests`, or `invoices` that reference the old name
- **Preset deletion** — deleting a preset doesn't warn about existing case requests using that preset type
- **Tag changes** — updating tag presets doesn't propagate to existing tagged assets

### 5. Module Robustness Issues
- **Billing**: No linked expenses tab; no invoice-level activity log
- **Production**: CommunicationHub may not render if `related_type: 'production_job'` isn't handled
- **Inventory**: `canEdit` check exists but production role with `domain` access can't create transactions (RLS allows it but UI may block)
- **Dispatch**: No shipment notification to external clients
- **PresetForms**: Production template and packaging preset tabs may have been seeded but UI tabs not added

### 6. Email Integration Gaps
- `notifications.ts` uses `templateName: 'notification-test'` for ALL email sends — should use event-specific templates
- No email triggered on: invoice status change, shipment created, low stock alert, case converted

---

## Implementation Plan

### Phase 1: Fix Navigation (Sidebar, MoreDrawer, BottomNav)

**Sidebar.tsx:**
- Add Finance link under Billing section (show for admin, accounts, coordinator)
- Move CRM to show for admin, sales, customer_agent, coordinator
- Show Audit Logs for all staff roles (not just admin)
- Show Assets for designer role

**MoreDrawer.tsx:**
- Add Production section (Production Board, Pipeline, Dispatch, Inventory) with role checks
- Add Finance link under Billing section
- Add CRM, Assets links
- Add Expenses, Receipts under Billing
- Apply role-based visibility to Settings section links

**BottomNav.tsx:**
- Make tabs role-aware: production roles see Production as a tab; dispatch sees Dispatch

### Phase 2: Fix Share/Plan Links

- Redeploy `get-shared-report` edge function
- Change `/plan/:id` route from `requireAdmin` to `allowedRoles: ['admin', 'coordinator']` with coordinator getting `read` access
- Add phase share link button in PatientDetail phase section

### Phase 3: Search, Sort, Filter + List/Grid Toggle

Add to these modules:
- **Inventory**: search by name/category, sort by name/stock/cost, list/grid toggle
- **ProductionPipeline**: search by display_id/patient name
- **ProductionDashboard**: search + filters (job type, status, priority)
- **DispatchDashboard**: list/grid toggle
- **ExpensesList**: search by description/vendor, sort by date/amount
- **ReceiptsList**: search by reference, sort by date/amount

Reusable pattern: Add `viewMode` state (`'grid' | 'list'`), toggle button, search Input, and sort Select.

### Phase 4: Cascading Updates on Rename/Delete

**Settings.tsx — Entity Rename Cascade:**
When an entity name is updated, also update all references:
```
patients.clinic_name / doctor_name / lab_name / company_name
case_requests.clinic_name / doctor_name / lab_name
invoices.client_details (where matching)
user_assignments.assignment_value (where matching)
```

**PresetForms.tsx — Preset Delete Warning:**
Before deleting a preset, check if any `case_requests.request_type` or `invoices.presets_applied` reference it. Show confirmation with count.

### Phase 5: Module Enhancements

**Billing.tsx:**
- Add "Linked Expenses" tab showing expenses where `invoice_id` matches
- Respect `visible_to_client` flag for non-admin roles
- Add activity log section filtered by invoice ID from audit_logs

**Inventory.tsx:**
- Allow production role (domain access) to use the transaction dialog
- Add stock value summary card (sum of current_stock × cost_per_unit)

**DispatchDashboard.tsx:**
- Wire `sendNotification()` on shipment creation with `eventType: 'shipment_created'`

**ProductionJobEntry.tsx:**
- Ensure CommunicationHub renders with `relatedType="production_job"`
- Add material usage section linking to inventory transactions

### Phase 6: Email Template Wiring

**notifications.ts:**
- Map `eventType` to the correct email template name instead of always using `'notification-test'`
- Template mapping: `plan_published` → `plan-published`, `case_submitted` → `case-submitted`, etc.

**Add sendNotification calls to:**
- Invoice status changes in Billing.tsx
- Shipment creation in DispatchDashboard.tsx
- Case conversion in case-conversion.ts
- Low stock alerts in Inventory.tsx (already partially done)

### Phase 7: Additional Enhancements

- **Preset management**: Add production template and packaging preset tabs to PresetForms.tsx UI
- **Batch operations in Pipeline**: Select multiple jobs checkbox + "Advance Selected" button
- **SLA badges in Pipeline**: Red highlight for jobs past expected_ship_date
- **Export buttons**: CSV export on Inventory, BillingList, ExpensesList

---

## Database Migration

```sql
-- No schema changes needed — all required columns and tables exist
-- Only data operations if new notification templates are missing
```

## File Changes Summary

| File | Change |
|---|---|
| `src/components/Sidebar.tsx` | Add Finance, CRM, Audit Logs links with role visibility |
| `src/components/MoreDrawer.tsx` | Add Production, Finance, CRM, Assets, Expenses, Receipts sections with RBAC |
| `src/components/BottomNav.tsx` | Role-aware tab configuration |
| `src/App.tsx` | Change `/plan/:id` from requireAdmin to allowedRoles |
| `src/pages/Inventory.tsx` | Add search, sort, list/grid toggle, stock value card |
| `src/pages/ProductionPipeline.tsx` | Add search by display_id/patient |
| `src/pages/ProductionDashboard.tsx` | Add search, filters, list/grid toggle |
| `src/pages/DispatchDashboard.tsx` | Add list/grid toggle, wire shipment notifications |
| `src/pages/ExpensesList.tsx` | Add search, sort controls |
| `src/pages/ReceiptsList.tsx` | Add search, sort controls |
| `src/pages/Settings.tsx` | Add cascading rename for entities |
| `src/pages/PresetForms.tsx` | Add delete warning with usage check |
| `src/pages/Billing.tsx` | Add linked expenses tab, activity log |
| `src/lib/notifications.ts` | Map eventType to correct email template |
| Edge function redeploy | `get-shared-report` |

