

# Holistic Enhancement Plan: RBAC Hardening, Email Integration, Share Links Fix, Module Robustness

## Summary

This plan addresses 4 major areas: (1) Fix broken share links, (2) Fix and integrate email notifications across modules, (3) Harden RBAC with granular per-module access control, (4) Robustify billing/inventory/production/communication modules with missing integrations.

---

## 1. Fix Broken Share Links (Plan, Phase, Journey)

**Root cause**: The share links use `SHARE_BASE_URL = 'https://portal.snaponbraces.in'` but the app is not yet published to that domain. In the preview environment, the routes `/report/:token`, `/journey/:token`, `/phase/:token` exist but clicking "View Journey" opens to the production domain which doesn't resolve.

**Fix**:
- Update `src/lib/share-utils.ts` to use `window.location.origin` for in-app navigation and only use `portal.snaponbraces.in` for clipboard copy operations
- Fix `PatientDetail.tsx` to use `navigate()` for in-app viewing and only use `SHARE_BASE_URL` when copying share links to clipboard
- Redeploy `get-shared-report` edge function to ensure it's current

---

## 2. Email Integration — Fix SENDER_DOMAIN and Wire Notifications

**Root cause**: `send-transactional-email/index.ts` has `SENDER_DOMAIN = "portal.notify.snaponbraces.in"` but the verified domain is `notify.notifications.snaponbraces.in`. Every email send fails with "No email domain record found".

**Fix**:
- Re-scaffold transactional email templates via the tool (which bakes in the correct domain)
- Redeploy `send-transactional-email`, `handle-email-unsubscribe`, `handle-email-suppression`, `process-email-queue`
- Wire `sendNotification()` calls (which already trigger `send-transactional-email`) into all critical events that currently lack them:
  - Production stage transitions (forward and backward)
  - Invoice status changes (draft → published → paid)
  - Shipment created / delivered
  - Case request converted
  - Inventory low-stock alerts

---

## 3. Granular RBAC — Per-Module Access Matrix

**Current gap**: Routes use broad `allowedRoles` arrays but internal page content doesn't differentiate read-only vs. full access. Design sees production details; production sees design files; external users see internal stage details.

**Proposed Access Matrix**:

```text
Module              | admin | coordinator | production | designer | dispatch | accounts | sales | customer_agent | client roles
--------------------|-------|-------------|------------|----------|----------|----------|-------|----------------|-------------
Dashboard           | full  | full        | own-domain | own-domain| own-domain| finance  | crm   | cases          | own-projects
Projects/Patients   | full  | full        | read-stage | read-stage| read-stage| read     | read  | full           | own-only
Plan Editor         | full  | read        | —          | —        | —        | —        | —     | —              | —
Production Board    | full  | full        | full       | design-only| read   | read     | —     | read-stage     | stage-only
Pipeline            | full  | full        | post-design| design-stages| —    | —        | —     | —              | —
Dispatch            | full  | full        | read       | —        | full     | read     | —     | read           | tracking-only
Inventory           | full  | full        | read+use   | —        | read     | read     | —     | —              | —
Billing/Invoices    | full  | read        | —          | —        | —        | full     | read  | read           | own-invoices
Expenses            | full  | read        | —          | —        | —        | full     | —     | —              | —
Receipts            | full  | read        | —          | —        | —        | full     | —     | —              | own-receipts
Audit Logs          | full  | own-domain  | own-domain | own-domain| own-domain| finance | —     | cases          | —
CRM Hub             | full  | read        | —          | —        | —        | —        | full  | read           | —
Team Management     | full  | —           | —          | —        | —        | —        | —     | —              | —
Assets              | full  | full        | job-assets | job-assets| —       | —        | —     | case-assets    | own-assets
Messages/Comms      | full  | full        | job-scoped | job-scoped| job-scoped| —      | —     | case-scoped    | own-project
Settings/Presets    | full  | —           | —          | —        | —        | —        | —     | —              | —
```

**Implementation**:

### 3a. Enhanced ProtectedRoute
- Add `moduleAccess` prop supporting `'full' | 'read' | 'domain'`
- Pass access level down via context so page components can conditionally hide edit/delete controls

### 3b. Route-Level Changes in `App.tsx`
- **Pipeline**: Designer sees only `design` and `design_approval` stages; production sees post-design stages
- **Billing**: Allow `accounts` and `sales` roles; hide edit controls for read-only roles
- **Audit Logs**: Already has RBAC via RLS — extend route to allow staff roles (not just admin)
- **Assets**: Allow `customer_agent` role (case-scoped assets)
- **CRM**: Allow `sales` and `customer_agent` (read-only)
- **Kanban**: Allow `customer_agent` and `sales`

### 3c. External Client Access Scoping
- When a client role (lab/clinic/doctor/user) views a project in production, show ONLY the current stage name and status — hide all internal details (designer, technician, notes, materials)
- Add `isExternalView` flag derived from role in production pages
- Filter `CommunicationHub` messages: external users see only `external` type messages

### 3d. Designer vs Production Separation
- In `ProductionPipeline.tsx`: Designer role sees only stages `design` and `design_approval`; production role sees only stages from `printing` onward
- In `ProductionJobEntry.tsx`: Designer sees design-related fields; production sees manufacturing fields
- In `ProductionDashboard.tsx`: Filter job list by role-relevant stage range

---

## 4. Module Robustness Enhancements

### 4a. Communication Hub in Production Jobs
- Add `CommunicationHub` to `ProductionJobEntry.tsx` with `relatedType: 'production_job'`
- Support both internal (staff-only) and external (visible to client) message types
- Add file upload for design files, QC photos scoped to the job

### 4b. Billing Module Hardening
- Add `logAction()` with re-auth to: receipt deletion, invoice status revert
- Wire invoice-created / payment-recorded notifications to send emails
- Add activity log tab showing audit entries for the specific invoice

### 4c. Inventory Module Hardening
- Add low-stock notification: when a transaction reduces stock below `min_stock`, auto-notify admin + coordinator
- Add inventory cost report (total value of stock)
- Wire stock transactions from `ProductionJobEntry.tsx` — material usage picker

### 4d. Production Pipeline Robustness
- Add SLA tracking: highlight jobs exceeding expected ship date
- Add batch operations: select multiple jobs, advance stage together
- Add QC status tracking per stage (pass/fail/pending)

### 4e. Dispatch Module Enhancement
- Add print packing slip using existing print engine pattern
- Wire shipment-created notification to external clients
- Link shipment expenses to finance module

### 4f. Asset Management in Production Lifecycle
- Pre-production: design files (STL, 3D scans) attached to job
- Production: QC photos attached per stage
- Post-production: final photos before dispatch
- All assets visible in `GlobalAssets.tsx` with production job context chips

---

## 5. Database Migration

```sql
-- No new tables needed; only minor additions

-- Add access_level to support module-level RBAC context (optional metadata)
-- Using existing user_assignments + user_roles tables for access control

-- Add notification templates for missing events
INSERT INTO notification_templates (event_type, title_template, body_template, is_email_enabled)
VALUES 
  ('shipment_created', 'Shipment Created', 'A shipment has been created for {{patient_name}}', true),
  ('shipment_delivered', 'Shipment Delivered', '{{patient_name}} shipment has been delivered', true),
  ('low_stock_alert', '⚠️ Low Stock: {{item_name}}', '{{item_name}} stock is at {{current_stock}} (minimum: {{min_stock}})', true),
  ('stage_backward', '⚠️ Stage Reverted: {{job_id}}', '{{user_name}} moved {{job_id}} backward from {{from_stage}} to {{to_stage}}. Reason: {{reason}}', true)
ON CONFLICT DO NOTHING;
```

---

## File Change Summary

| File | Change |
|---|---|
| `src/lib/share-utils.ts` | Add `getInAppShareUrl()` using `window.location.origin` |
| `src/pages/PatientDetail.tsx` | Use origin-based URLs for in-app navigation |
| `src/components/ProtectedRoute.tsx` | Add `moduleAccess` prop and context |
| `src/App.tsx` | Update route `allowedRoles` per access matrix |
| `src/pages/ProductionPipeline.tsx` | Filter stages by role; add SLA highlighting |
| `src/pages/ProductionDashboard.tsx` | Filter by role-relevant stages |
| `src/pages/ProductionJobEntry.tsx` | Add CommunicationHub, file uploads, role-based field visibility |
| `src/pages/Billing.tsx` | Wire email notifications, add activity log tab |
| `src/pages/Inventory.tsx` | Add low-stock alerts, cost report |
| `src/pages/DispatchDashboard.tsx` | Print packing slip, shipment notifications |
| `src/pages/AuditLogs.tsx` | Open route to staff roles (already RBAC via RLS) |
| `src/pages/GlobalAssets.tsx` | Production job context chips |
| `src/pages/BillingList.tsx` | Allow accounts/sales access |
| `src/pages/CRMHub.tsx` | Allow sales/customer_agent read access |
| `src/lib/notifications.ts` | Wire new event types |
| `send-transactional-email/index.ts` | Re-scaffold with correct SENDER_DOMAIN |
| **Migration SQL** | Seed missing notification templates |

## Implementation Order

1. Fix share links (quick win)
2. Re-scaffold email with correct domain + redeploy
3. RBAC hardening — routes + role-based UI filtering
4. Communication hub + assets on production jobs
5. Billing/Inventory/Dispatch robustness
6. Seed notification templates + wire notifications across modules

