

# Comprehensive Dental/Orthodontic Lab Management Enhancement Plan

## Summary

This plan addresses the critical gaps you've identified: role assignment in user management, production/dispatch/inventory presets, expense-to-invoice linkage with client visibility controls, a complete financial ledger system, expanded job types for dental vs orthodontic work, and granular RBAC across all modules.

---

## Current Gaps Identified

1. **Role assignment is broken** — CreateUserDialog and TeamManagement only support `admin` | `user`. The 12 defined roles (coordinator, production, designer, dispatch, accounts, sales, customer_agent, lab, clinic, doctor) cannot be assigned from the UI.
2. **No production/dispatch/inventory presets** — Presets exist for billing, expenses, work orders, but not for production materials, dispatch packaging, or job-type-specific workflows.
3. **Expense-invoice linkage exists but lacks client visibility controls** — Expenses have `visible_to_client` and `invoice_id` columns, but the Billing detail page doesn't show linked expenses or respect the visibility flag.
4. **No financial ledger/summary** — No consolidated view of receivables, payables, profitability per job/client.
5. **Limited job types** — Only generic types (aligner, retainer, splint, model). No dental-specific types (crown & bridge, veneer, denture, implant guide).

---

## 1. Role Assignment in User Management

### CreateUserDialog.tsx
- Add a **Role** dropdown with all 12 roles: `admin, user, lab, clinic, doctor, customer_agent, coordinator, accounts, sales, production, dispatch, designer`
- Group them visually: **External** (user, lab, clinic, doctor) | **Internal Staff** (coordinator, customer_agent, accounts, sales, production, dispatch, designer) | **Admin**
- Pass selected role to `create-user` edge function

### create-user edge function
- Accept `role` parameter in body schema
- Insert selected role instead of hardcoded `'user'`

### TeamManagement.tsx
- Update `TeamMember.role` type from `'admin' | 'user'` to `AppRole`
- Add role change dropdown in edit dialog (via `manage-user` edge function)
- Display role with color-coded badges per category

### manage-user edge function
- Add `change_role` action that updates `user_roles.role`

---

## 2. Production, Dispatch & Inventory Presets

### New preset categories in PresetForms.tsx
Add tabs/sections for:
- **Production Job Templates** — predefined job configurations (material, stage count, arch, priority) per job type
- **Stage Checklists** — QC checklist items per production stage
- **Packaging Presets** — standard packaging types for dispatch (box sizes, labels, inserts)
- **Material Presets** — default inventory items with cost/supplier for quick restock

### Expanded Job Types
Add dental lab job types beyond orthodontics:
- `aligner`, `retainer`, `splint`, `model` (existing)
- `crown_bridge`, `veneer`, `denture`, `implant_guide`, `surgical_guide`, `whitening_tray`, `night_guard`, `space_maintainer`, `mouthguard`

Each job type maps to a default production pipeline (some skip design stages, some have different QC requirements).

### Database migration
- Seed production presets into `presets` table with `type = 'production_template'` and `type = 'packaging_preset'`

---

## 3. Expense-Invoice Linkage & Client Visibility

### Billing.tsx — Linked Expenses Tab
- Add "Expenses" tab on invoice detail showing expenses where `invoice_id` matches
- For admin/accounts: show all linked expenses with billable/non-billable flags
- For client roles: show ONLY expenses where `visible_to_client = true`
- Allow admin to link/unlink expenses from invoice detail

### ExpensesList.tsx — Invoice Linking
- Add "Link to Invoice" action that sets `expense.invoice_id`
- Add "Link to Job" action that sets `expense.patient_id` (via production job's patient)
- Show relational badge to linked invoice

### Production Cost Tracking
- When a production job uses inventory materials (via inventory transactions), auto-create expense records with `visible_to_client = false` and linked to the job's invoice

---

## 4. Complete Financial Ledger System

### New Page: Financial Dashboard (`/finance`)
Accessible to: admin, accounts, coordinator (read)

Sections:
- **Receivables** — Outstanding invoice balances grouped by client/entity
- **Revenue** — Total invoiced amounts by period (monthly/quarterly)
- **Expenses** — Total expenses by category, billable vs non-billable
- **Profitability** — Per-job profit = invoice amount - linked expenses - material costs
- **Payment Aging** — Overdue invoices by 30/60/90 day buckets
- **Client Ledger** — Per-client statement: invoices, receipts, credits, balance

### Receipt Enhancements
- Add receipt delete capability (admin only, with re-auth + audit log)
- Add receipt edit (correction with audit trail)
- Update RLS to allow admin delete/update on receipts

### Credit Notes
- Support credit note type invoices (negative amounts) for returns/adjustments
- Link credit notes to original invoices

---

## 5. Granular RBAC — Module Permission Matrix

### Route-Level (App.tsx) — already partially done, needs completion:

| Module | Who sees it | Access level |
|--------|-------------|-------------|
| Finance Dashboard | admin, accounts, coordinator | full / full / read |
| Plan Editor | admin, coordinator | full / read |
| Preset Forms | admin, coordinator | full / read |
| Archives | admin | full |
| Notification Settings | admin | full |

### Field-Level RBAC in Components

**ProductionJobEntry.tsx:**
- Designer: sees design files, stage (design/design_approval), cannot see cost/pricing
- Production: sees manufacturing stages, materials, cannot see client details
- External client: sees only stage name + status badge, no internal notes/materials/personnel

**Billing.tsx:**
- Client roles: see their own invoices, can view receipts, cannot see internal expenses
- Accounts: full CRUD on invoices, receipts, expenses
- Sales: read invoices, no expense access

**Inventory.tsx:**
- Production: can use materials (create transactions), cannot edit items or pricing
- Coordinator: full management
- Dispatch/Accounts: read-only stock levels

---

## 6. Database Migration

```sql
-- Seed expanded job type presets
INSERT INTO presets (name, type, category, fee_usd, description, fields) VALUES
  ('Crown & Bridge', 'work_order', 'work_order', 5000, 'Crown and bridge fabrication', '[]'),
  ('Veneer', 'work_order', 'work_order', 6000, 'Porcelain/composite veneer', '[]'),
  ('Denture', 'work_order', 'work_order', 4500, 'Full/partial denture', '[]'),
  ('Implant Guide', 'work_order', 'work_order', 7000, 'Surgical implant guide', '[]'),
  ('Surgical Guide', 'work_order', 'work_order', 8000, 'Guided surgery template', '[]'),
  ('Space Maintainer', 'work_order', 'work_order', 2000, 'Pediatric space maintainer', '[]'),
  ('Mouthguard', 'work_order', 'work_order', 2500, 'Custom sports mouthguard', '[]')
ON CONFLICT DO NOTHING;

-- Seed production templates
INSERT INTO presets (name, type, category, description) VALUES
  ('Standard Aligner Pipeline', 'production_template', 'production_template', 'Full 10-stage aligner production'),
  ('Retainer Quick', 'production_template', 'production_template', 'Shortened retainer pipeline - skip design approval'),
  ('Crown & Bridge Pipeline', 'production_template', 'production_template', 'Wax-up, casting, finishing, glazing'),
  ('Model Only', 'production_template', 'production_template', 'Print and ship - minimal stages')
ON CONFLICT DO NOTHING;

-- Seed packaging presets
INSERT INTO presets (name, type, category, unit_price, description) VALUES
  ('Standard Box - Single Arch', 'packaging_preset', 'packaging_preset', 50, 'Single arch packaging'),
  ('Standard Box - Both Arches', 'packaging_preset', 'packaging_preset', 75, 'Dual arch packaging'),
  ('Express Packaging', 'packaging_preset', 'packaging_preset', 150, 'Rush order packaging with priority label'),
  ('International Shipping Box', 'packaging_preset', 'packaging_preset', 200, 'Export-grade packaging')
ON CONFLICT DO NOTHING;

-- Allow admin to update/delete receipts
CREATE POLICY "Admins can update receipts" ON public.receipts FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::text));
CREATE POLICY "Admins can delete receipts" ON public.receipts FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::text));
-- Allow accounts role to manage receipts
CREATE POLICY "Accounts can update receipts" ON public.receipts FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'accounts'::text));
CREATE POLICY "Accounts can delete receipts" ON public.receipts FOR DELETE TO authenticated USING (has_role(auth.uid(), 'accounts'::text));
```

---

## 7. File Changes Summary

| File | Change |
|---|---|
| **Migration SQL** | Seed presets, receipt RLS policies |
| `src/components/CreateUserDialog.tsx` | Add role selector with grouped roles |
| `supabase/functions/create-user/index.ts` | Accept and apply role parameter |
| `src/pages/TeamManagement.tsx` | Support all AppRole types, role change UI |
| `src/pages/ProductionJobEntry.tsx` | Expand JOB_TYPES, add dental job types |
| `src/pages/Billing.tsx` | Add linked expenses tab with visibility control |
| `src/pages/FinancialDashboard.tsx` | **New** — Ledger, receivables, aging, profitability |
| `src/App.tsx` | Add `/finance` route with RBAC |
| `src/pages/PresetForms.tsx` | Add production template and packaging preset tabs |
| `src/pages/ExpensesList.tsx` | Add invoice/job linking actions |
| `src/pages/Inventory.tsx` | Enforce domain access for production role |
| `src/lib/notifications.ts` | Wire payment-recorded and invoice-overdue events |

## Implementation Order

1. Fix role assignment (CreateUserDialog + create-user function + TeamManagement) — **highest priority, currently broken**
2. Database migration (presets, RLS)
3. Expand job types across production module
4. Expense-invoice linkage in Billing detail
5. Financial Dashboard page
6. Preset expansion for production/dispatch
7. Wire remaining notifications

