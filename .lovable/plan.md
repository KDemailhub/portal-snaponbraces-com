## Goal

Take the **closed-loop "lot spine"** we just shipped for aligners and apply it as a **universal device-batch + vendor-tracking + approval workflow** across all dental-lab products (retainers, splints, models, nightguards, crowns, etc.) — while adding **granular RBAC** so clinics see *reports only* and can *trigger production* without ever seeing raw design files.

The aligner system is already 80% generic (`device_type` column exists, `production_jobs` + `shipments` are reused). We will **extend, not duplicate**.

---

## 1. Architecture decision — one spine for all devices

**Recommendation:** Keep `aligner_lots` for aligners (zero risk to working flow), and introduce a thin parallel table `device_lots` for non-aligner products. Both share the same state machine, the same vendor-tracking columns, the same trigger contracts, and a unified RPC layer.

Why two tables instead of forcing everything into one?
- `aligner_lots` is tightly coupled to `aligner_treatments` (FK + auto-advance trigger on stage 2-from-end). Retainers/splints/crowns have no `treatment_id` parent — they hang off `case_requests` / `production_jobs` directly.
- Forcing one table means nullable FKs everywhere and broken constraints. Two thin tables sharing one **view** (`v_all_lots`) is cleaner and keeps existing aligner code untouched.

Both tables expose identical columns to a unified UI component (`<LotsTracker>` driven by the view).

```text
                  ┌──────────────────┐
                  │  v_all_lots      │  ← UI reads this
                  │  (UNION view)    │
                  └────────┬─────────┘
            ┌──────────────┴──────────────┐
            ▼                             ▼
   aligner_lots (existing)        device_lots (new)
   ↑ aligner_treatments           ↑ case_requests / production_jobs
```

---

## 2. Vendor tracking — internal vs external production

Add a **`vendor_orders`** table that any lot (aligner or device) can reference. This is the single source of truth for "we sent this to an outside lab and are waiting".

```text
vendor_orders
├── id, vendor_id (→ crm_entities), vendor_email, vendor_name
├── lot_id, lot_kind ('aligner_lot' | 'device_lot')
├── patient_id, production_job_id
├── status: pending_email | email_sent | acknowledged
│         | in_production | shipped_by_vendor | received | cancelled
├── tracking_number, tracking_url, carrier
├── sent_email_id (→ communications.id — the outbound email)
├── ack_received_at, expected_arrival_date, received_at, received_by
├── manual_status_notes (free-text log)
└── timestamps + created_by
```

**Lifecycle:**
1. Admin clicks **Outsource** on a lot → modal picks vendor (from CRM) → drafts email from admin's address (using existing transactional email infra).
2. Email sent → `vendor_orders.status = email_sent`, lot status = `in_production`.
3. Admin manually advances: *Acknowledged → In production → Shipped by vendor* (each step optionally attaches tracking #).
4. When the **physical product is received in-house**, admin clicks **Mark received** → vendor_order closes, lot transitions to `ready_dispatch` (re-enters our normal logistical cycle), inventory item auto-created if applicable.
5. From here, the existing shipment/handover flow runs unchanged.

This keeps external tracking **manual but structured** (no fragile vendor-API integration), and the moment goods arrive everything snaps back to the existing internal pipeline.

---

## 3. Granular RBAC — clinic-as-approver pattern

Today `clinic` role can view patients but the permission matrix has no concept of **"see report, not design"**. We will add three new resource-level permission keys to the existing `permissions` table (no schema change — table already supports `resource`):

| Module | Action | Resource | Meaning |
|---|---|---|---|
| `production` | `view` | `report` | Can see the diagnostic report / treatment plan output |
| `production` | `view` | `design` | Can see raw design files (STL, deck, internal notes) |
| `production` | `approve` | `report` | Can sign off a report → triggers production request |
| `production` | `create` | `request` | Can submit "request for production" to admin |

Default seeds:
- `clinic`: `production.view.report` + `production.approve.report` + `production.create.request` (NOT `production.view.design`)
- `doctor`: same as clinic + `production.view.design`
- `lab` / `production` / `designer`: full `production.*`
- `admin`: bypasses all (already does)

Then update **2 components** to honour resource gates:
- `ProductionJobEntry.tsx` — wrap the design-files panel in `<Can module="production" action="view" resource="design">`
- `WorkOrderDetail.tsx` — wrap STL/asset thumbnails the same way; surface the report panel for clinic role

Add **Approval CTA** on the report panel: when a clinic user opens a finalized plan/report, show "Approve & request production" button (gated by `production.approve.report`). Clicking it:
- Creates a `case_request` of kind `production_from_report` linked to the patient + plan
- Creates a `journey_step` for admin: "Production request from {clinic}"
- Notifies all admins via the bell + email
- Logs to ledger and audit

Admin's existing inbox (`/inbox/next`) already surfaces journey steps — zero UI work needed there.

---

## 4. Database changes (single migration)

```sql
-- 4a. New table: device_lots (mirror of aligner_lots, no treatment FK)
CREATE TABLE public.device_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_request_id uuid REFERENCES case_requests(id) ON DELETE SET NULL,
  production_job_id uuid REFERENCES production_jobs(id) ON DELETE SET NULL,
  shipment_id uuid REFERENCES shipments(id) ON DELETE SET NULL,
  device_type text NOT NULL,           -- crown, bridge, retainer, splint, model, nightguard, …
  device_subtype text,
  quantity int NOT NULL DEFAULT 1,
  arch text CHECK (arch IN ('upper','lower','both','n/a')),
  status text NOT NULL DEFAULT 'planned',  -- same enum as aligner_lots
  approval_required boolean NOT NULL DEFAULT false,
  approved_at timestamptz, approved_by uuid,
  eta_ship_date date, eta_delivery_date date,
  shipped_at timestamptz, delivered_at timestamptz,
  acknowledged_at timestamptz, acknowledged_by uuid,
  handed_over_at timestamptz, handed_over_by uuid,
  notes text, created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
-- + RLS mirroring aligner_lots policies
-- + indexes on (patient_id, status), (production_job_id), (shipment_id)

-- 4b. Vendor orders (works for both lot kinds)
CREATE TABLE public.vendor_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_kind text NOT NULL CHECK (lot_kind IN ('aligner_lot','device_lot')),
  lot_id uuid NOT NULL,                -- soft FK; resolved by trigger on insert
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  production_job_id uuid REFERENCES production_jobs(id) ON DELETE SET NULL,
  vendor_entity_id uuid,               -- → crm_entities.id (optional)
  vendor_name text NOT NULL,
  vendor_email text,
  status text NOT NULL DEFAULT 'pending_email'
    CHECK (status IN ('pending_email','email_sent','acknowledged','in_production',
                      'shipped_by_vendor','received','cancelled')),
  tracking_number text, tracking_url text, carrier text,
  sent_email_communication_id uuid,
  ack_received_at timestamptz,
  expected_arrival_date date,
  received_at timestamptz, received_by uuid,
  manual_status_notes text,
  created_by uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
-- + RLS: admin/coordinator/dispatch full; others read-only via patient access

-- 4c. Unified view for UI
CREATE VIEW public.v_all_lots AS
  SELECT id, 'aligner_lot' AS kind, patient_id, production_job_id, shipment_id,
         device_type, status, eta_ship_date, eta_delivery_date,
         shipped_at, delivered_at, acknowledged_at, handed_over_at,
         notes, created_at
    FROM aligner_lots
  UNION ALL
  SELECT id, 'device_lot', patient_id, production_job_id, shipment_id,
         device_type, status, eta_ship_date, eta_delivery_date,
         shipped_at, delivered_at, acknowledged_at, handed_over_at,
         notes, created_at
    FROM device_lots;

-- 4d. Triggers (mirror aligner_lots)
-- tg_device_lot_state_to_note    → unified ledger
-- tg_vendor_order_to_lot         → keep lot.status synced when vendor advances
-- tg_vendor_order_received       → lot → ready_dispatch + create inventory_item if device

-- 4e. RPCs
-- approve_device_lot_production(_lot_id, _vendor_*) — same shape as aligner
-- mark_vendor_received(_vendor_order_id, _notes)
-- request_production_from_report(_plan_id, _patient_id, _notes) — clinic CTA

-- 4f. Permission rows
INSERT INTO permissions (module, action, resource) VALUES
  ('production','view','report'), ('production','view','design'),
  ('production','approve','report'), ('production','create','request')
ON CONFLICT DO NOTHING;
-- + role_permissions seeds for clinic / doctor / lab / production / designer
```

---

## 5. Edge function changes

**`event-dispatcher/index.ts`** — add 4 reactions:
- `vendor_order.email_sent` → email vendor + log
- `vendor_order.received` → notify admin/coordinator/dispatch
- `device_lot.*` → reuse the aligner-lot fan-out logic (refactor handler to be lot-kind agnostic)
- `production_request.created` (from clinic) → notify all admins

No new edge function needed; we extend the existing dispatcher.

---

## 6. UI changes

| File | Change |
|---|---|
| `src/services/lots.ts` (new) | Generic service reading `v_all_lots`; aligner-specific calls remain in `aligner-lots.ts` |
| `src/services/vendor-orders.ts` (new) | CRUD + `markReceived` |
| `src/components/lots/LotsTracker.tsx` (new) | Generalised version of `AlignerLotsTracker`, drives off `v_all_lots`. Aligner page keeps using its existing component (no regression). |
| `src/components/lots/OutsourceDialog.tsx` (new) | Vendor picker + email composer + tracking fields |
| `src/components/lots/VendorTrackingPanel.tsx` (new) | Manual status timeline + "Mark received" CTA |
| `src/pages/ProductionJobEntry.tsx` | Wrap design-files panel with resource gate; show LotsTracker |
| `src/pages/WorkOrderDetail.tsx` | Same gate; surface report panel for clinic role |
| `src/components/TreatmentPlanOptionsPanel.tsx` | Add "Approve & request production" CTA gated by `production.approve.report` |
| `src/pages/Settings.tsx` (permissions matrix) | New rows auto-appear via `permission-resources.ts` registry |
| `src/lib/permission-resources.ts` | Register the 4 new resource entries |

---

## 7. Safety & non-regression

- **Existing aligner flow is untouched.** All new code lives in new files; existing `aligner_lots` table, triggers, and RPCs are not modified.
- **RLS first-class** on every new table; mirrors the proven `can_access_patient` pattern.
- **No CHECK constraints on time-based fields** (per project memory).
- **Idempotent RPCs** — re-running `approve_device_lot_production` returns the existing job.
- **Soft-delete aware** — all reads filter `is_deleted = false` where the joined table supports it.
- **Realtime** — add `device_lots` and `vendor_orders` to `supabase_realtime` publication so the tracker updates live.
- **Linter pass** — expected ~4 new "security definer view" warnings on `v_all_lots`; document in security memory.
- **Backfill** — none required; existing aligner lots remain in their own table.

---

## 8. Open questions (will ask after approval if needed)

1. Should clinic-approved production requests **auto-create** the production job, or always require admin review? (Default: require admin review — safer.)
2. For the outsourcing email, do you want a **template per device type** or one generic template the admin edits per send? (Default: one editable template seeded for crown / aligner / retainer.)
3. Should `vendor_orders` support **multiple vendors per lot** (e.g. failover)? (Default: one active vendor per lot; cancel + create new for failover.)

I'll proceed with the defaults unless you flag otherwise on approval.

---

## Deliverable summary

- 1 migration (3 tables/views, ~6 triggers, 3 RPCs, permission seeds)
- 1 edge-function patch (event-dispatcher reactions)
- 5 new UI files + 4 small edits to existing pages
- Zero changes to working aligner pipeline, billing, kanban, or auth

End result: every dental-lab product flows through the **same lot → (in-house OR vendor) → shipment → handover** loop; clinics get a clean report-only experience with a one-click approve-to-produce CTA; admins keep full control over outsourcing with full audit trail.
