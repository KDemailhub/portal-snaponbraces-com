

# Holistic Plan: Unified Lab Ecosystem — CRM, Projects, Finance, Communication, Assets, Production, Dispatch

## Vision

Transform the existing platform into a **single unified ecosystem** where every module is interconnected. A case request flows seamlessly into a project, which can spawn production jobs, which link back to invoices, communications, and shipments — all cross-navigable via relational badges. No module is siloed.

## Current State

The app already has strong foundations across 7 domains:
- **CRM** — entity management (users, clinics, labs, companies, doctors)
- **Projects** — patient workbench with phases, plans, remarks, tasks
- **Finance** — invoices, receipts, expenses with GST/HSN, presets, print engine
- **Communication** — project-scoped hub + direct messaging
- **Assets** — centralized file repo with clinical tagging
- **Case Requests** — work order submission with conversion to projects
- **Production/Dispatch** — job board, pipeline, shipments (newly added but standalone)

**The gap**: Production/Dispatch modules exist but are **disconnected** from the rest of the ecosystem. They don't link to projects, invoices, communications, or assets. The case conversion doesn't auto-create production jobs. There's no inventory tracking.

## Plan: 6 Integration Workstreams

### 1. Case → Project → Production Auto-Flow

**What**: When a case request is converted to a project, automatically create a production job linked to both the case request and the new patient/project.

**Changes**:
- `src/lib/case-conversion.ts` — After creating patient/phase/plan, insert a `production_jobs` row with `case_request_id`, `patient_id`, job type from the work order preset, and auto-generate production stages
- `WorkOrderDetail.tsx` — Add a "Production Job" relational badge linking to the linked production job
- `ProductionJobEntry.tsx` — Add patient name display, link to project, and link to case request via relational badges

### 2. Production ↔ Project Relational Integration

**What**: Production jobs become visible from the project workbench, and production pages link back to projects/invoices.

**Changes**:
- `PatientDetail.tsx` — Add a "Production" tab showing all production jobs linked to this patient, with status badges and click-to-navigate
- `ProductionDashboard.tsx` and `ProductionPipeline.tsx` — Add relational navigation badges (patient name → project, case request badge, invoice badge)
- `ProductionJobEntry.tsx` — Add patient search/picker, link to linked case request and invoice, add communication hub for internal notes
- `RelationalPreviewDrawer.tsx` — Support `production_job` entity type for hover previews

### 3. Production → Invoice Auto-Generation

**What**: When a production job reaches "Ready for Dispatch" or is completed, offer to auto-generate or link an invoice.

**Changes**:
- `ProductionPipeline.tsx` — When advancing to `ready_dispatch`, prompt to generate draft invoice if none exists (reuse existing invoice creation logic from `case-conversion.ts`)
- `Billing.tsx` — Display linked production job badge on invoices that have a `case_request_id` matching a production job
- Add `production_job_id` column to `invoices` table for direct linking

### 4. Communication & Assets on Production Jobs

**What**: Every production job gets its own communication thread and asset attachments (design files, QC photos).

**Changes**:
- `ProductionJobEntry.tsx` — Embed `CommunicationHub` component scoped to the production job (using `related_type: 'production_job'`, `related_id: job.id`)
- `ProductionJobEntry.tsx` — Add file upload section for design files, QC photos, scans, using existing asset upload pattern with tagging
- `GlobalAssets.tsx` — Include production job assets in the global repository with "Production Job" relational context chip

### 5. Dispatch ↔ Finance & Communication

**What**: Shipments link to invoices and trigger notifications. Expenses can be tagged to shipments.

**Changes**:
- `DispatchDashboard.tsx` — Show linked invoice status per job, add relational badges to patient/project
- `ExpensesList.tsx` — Allow tagging expenses to a shipment (shipping costs)
- Add shipment-created notification template for customer notification
- `DispatchDashboard.tsx` — Add print shipping label / packing slip using existing print engine pattern

### 6. Inventory Foundation

**What**: Basic material/inventory tracking that integrates with production jobs and expenses.

**Database changes**:
- Create `inventory_items` table: id, name, category, unit, current_stock, min_stock, cost_per_unit, supplier, notes
- Create `inventory_transactions` table: id, item_id, job_id, qty, transaction_type (use/restock/adjust), notes, created_by, created_at

**Code changes**:
- New page `Inventory.tsx` — Material catalog with stock levels, low-stock alerts
- `ProductionJobEntry.tsx` — Material picker that shows available stock
- `Sidebar.tsx` — Add Inventory link for admin/production/coordinator roles
- Expense auto-creation when restocking inventory

## Database Migration

```sql
-- Link invoices to production jobs
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS production_job_id uuid;

-- Inventory tables
CREATE TABLE inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text DEFAULT 'material',
  unit text DEFAULT 'pcs',
  current_stock numeric DEFAULT 0,
  min_stock numeric DEFAULT 0,
  cost_per_unit numeric DEFAULT 0,
  supplier text,
  notes text,
  is_deleted boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL,
  job_id uuid,
  qty numeric NOT NULL,
  transaction_type text NOT NULL DEFAULT 'use',
  notes text,
  created_by uuid,
  created_at timestamptz DEFAULT now()
);

-- RLS for both tables
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;

-- Admin full access
CREATE POLICY "Admins manage inventory" ON inventory_items FOR ALL
  TO authenticated USING (has_role(auth.uid(), 'admin'))
  WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Staff read inventory" ON inventory_items FOR SELECT
  TO authenticated USING (
    has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'coordinator')
    OR has_role(auth.uid(), 'dispatch') OR has_role(auth.uid(), 'accounts')
  );

CREATE POLICY "Admins manage transactions" ON inventory_transactions FOR ALL
  TO authenticated USING (has_role(auth.uid(), 'admin'))
  WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Production staff can insert transactions" ON inventory_transactions FOR INSERT
  TO authenticated WITH CHECK (
    has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'coordinator')
  );

CREATE POLICY "Staff read transactions" ON inventory_transactions FOR SELECT
  TO authenticated USING (
    has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'coordinator')
    OR has_role(auth.uid(), 'accounts')
  );

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE inventory_items;
ALTER PUBLICATION supabase_realtime ADD TABLE inventory_transactions;
```

## File Change Summary

| File | Change |
|---|---|
| **Migration SQL** | Add `production_job_id` to invoices, create inventory tables with RLS |
| `src/lib/case-conversion.ts` | Auto-create production job + stages on case conversion |
| `src/pages/PatientDetail.tsx` | Add Production tab showing linked jobs |
| `src/pages/ProductionJobEntry.tsx` | Add patient picker, relational badges, CommunicationHub, file uploads, material/inventory picker |
| `src/pages/ProductionDashboard.tsx` | Add relational nav badges (patient, case, invoice) |
| `src/pages/ProductionPipeline.tsx` | Add relational badges, auto-invoice prompt on ready_dispatch |
| `src/pages/DispatchDashboard.tsx` | Add relational badges, print packing slip, link to invoice/expense |
| `src/pages/WorkOrderDetail.tsx` | Add production job relational badge |
| `src/components/RelationalPreviewDrawer.tsx` | Support `production_job` and `shipment` entity types |
| `src/pages/Inventory.tsx` | **New** — Material catalog, stock management, transaction log |
| `src/components/Sidebar.tsx` | Add Inventory nav link |
| `src/pages/GlobalAssets.tsx` | Include production job assets with context chips |
| `src/pages/ExpensesList.tsx` | Allow shipment tagging |
| `src/types.ts` | Add ProductionJob, InventoryItem interfaces |

## Implementation Order

1. Database migration (inventory tables + invoice column)
2. Case conversion auto-creates production jobs (the critical integration link)
3. Relational badges across all production/dispatch pages
4. Communication hub + assets on production jobs
5. Production tab on PatientDetail
6. Inventory page and material picker
7. Dispatch print + expense linking

