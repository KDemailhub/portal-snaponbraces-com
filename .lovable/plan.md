

# Analysis: Strengthening This Platform Into a Complete Dental Lab Management Application

## What Exists Today — Full Module Inventory

| Module | Files | Lines | Capability |
|---|---|---|---|
| **Auth & RBAC** | Auth, AdminActivate, TeamManagement, useRole, useImpersonation | ~800 | 5 roles (admin/user/lab/clinic/doctor), user assignments with entity scoping and expiry, impersonation mode |
| **Dashboard** | Dashboard (837 lines), ClientDashboard (617 lines) | 1,454 | Admin: grid/list view, doctor/clinic/lab filters, bulk import, activity feed. Client: project overview, plan statuses, recent activity |
| **Project Workbench** | PatientDetail (1,497 lines) | 1,497 | Full patient record with phases, plans, remarks, tasks, communication hub, invoices, assets, sharing links, assignee management |
| **Plan Editor** | PlanEditor (1,696 lines) | 1,696 | Image/video/audio sections, IPR diagrams, tooth movement charts, feasibility, AI PDF parsing (Gemini), CSV imports, asset picker |
| **Kanban** | GlobalKanban (508 lines) | 508 | Drag-and-drop plan workflow (7 statuses), SLA tracking, doctor filtering |
| **Case Requests / Work Orders** | CaseSubmission (1,223 lines), SubmittedCases (334 lines), WorkOrderDetail (319 lines) | 1,876 | Multi-item work orders, dynamic forms, preset linking, status lifecycle, tooth chart, file attachments, case-to-project conversion |
| **Billing** | Billing (1,202 lines), BillingList, ExpensesList, ReceiptsList | ~2,400 | GST/HSN invoicing, multi-currency, line items, receipts, expenses, credits, print engine, view-only mode, expense presets |
| **CRM Hub** | CRMHub (563 lines) | 563 | Unified entity management (users/clinics/labs/companies/doctors), linked projects/invoices/assignments |
| **Communication** | Messages, CommunicationHub | ~800 | Project-scoped hub + direct messaging with multi-recipient, subject threads, file attachments |
| **Assets** | GlobalAssets | ~400 | Centralized file repository with 14 clinical tag presets, filtering, relational context chips |
| **Notifications** | Notifications, NotificationSettings, NotificationBell | ~600 | In-app + transactional email (Resend) with template engine, email queue (pgmq) |
| **Settings** | Settings | ~400 | Entity management (doctors, clinics, labs, companies) with contact details, GST, address |
| **Presets** | PresetForms | ~600 | Work order types, plan presets, request types, expense items, tag presets |
| **Sharing** | ReportView, JourneyView | ~600 | Public unauthenticated links for plans, phases, patient journeys |
| **Audit** | AuditLogs | ~200 | Full activity logging with old/new value tracking |
| **Archives** | AdminArchives | ~300 | Soft-delete with cascading restore/permanent delete |

**Total: ~13,000+ lines of application code across 25+ pages and 30+ components.**

---

## Unique Strengths

1. **Relational ecosystem** — Every entity cross-linked with navigation badges and preview drawers
2. **Dual ownership model** — Primary + secondary user assignments with entity-based scoping
3. **Comprehensive RLS** — Server-side `can_access_patient` helper enforcing all access control
4. **Office-ready print engine** — Static HTML table rendering for invoices/receipts
5. **AI-powered parsing** — Gemini 2.5 Flash for PDF/image extraction into plan data
6. **Real-time sync** — Supabase Realtime on all core tables
7. **Preset engine** — Flexible, extensible preset system for work orders, plans, billing, tags
8. **Transactional email pipeline** — Queue-based email delivery with React Email templates

---

## Gap Analysis: Current State vs Complete Aligner Lab Management

### Roles Gap
| Current | Needed |
|---|---|
| admin, user, lab, clinic, doctor | + **customer_agent** (handles customer inquiries, case intake), **coordinator** (manages production scheduling), **accounts** (financial-only access), **sales** (leads, quotations, targets), **production** (job entry, tracking), **dispatch** (shipment tracking), **designer** (3D design assignment) |

### Missing Modules for Aligner Lab

| Module | Priority | Description |
|---|---|---|
| **Production Job Board** | HIGH | Job entry with appliance type (aligners, retainers, splints), material selection, stage tracking (scan received → design → print → thermoform → trim → QC → pack), assigned technician, batch tracking |
| **Production Pipeline / Kanban** | HIGH | Visual pipeline: Design Queue → In Design → Design Approval → Manufacturing → QC → Packing → Ready for Dispatch. Per-stage time tracking and SLA alerts |
| **Dispatch & Shipping** | HIGH | Shipment creation, courier integration, tracking numbers, delivery confirmation, dispatch log with batch grouping by destination |
| **Customer Agent Dashboard** | MEDIUM | Incoming case triage, customer communication, case status updates, escalation workflow |
| **Sales Module** | MEDIUM | Lead management, quotation generation (using preset engine), sales targets, conversion tracking, follow-up reminders |
| **Accounts Dashboard** | MEDIUM | Role-restricted view: invoices, receipts, expenses, P&L summary, outstanding payments, aging reports |
| **3D Design Assignment** | MEDIUM | Designer workload view, case assignment queue, design revision tracking, design file versioning |
| **Material/Inventory Tracking** | MEDIUM | Material catalog (aligner sheets, resin, packaging), stock levels, auto-deduct on job completion, purchase orders |
| **QC Checklist Module** | MEDIUM | Per-job quality checkpoints, pass/fail recording, defect categorization, rework triggers |
| **Analytics Dashboard** | MEDIUM | Revenue charts, production throughput, turnaround times, defect rates, customer-wise analysis |
| **Customer Portal Enhancement** | LOW | Self-service: case submission status, invoice history, shipment tracking, design approval interface |
| **Quotation Builder** | LOW | Pre-invoice quotes with validity period, convert-to-invoice, customer acceptance workflow |

### Partially Exists (Needs Enhancement)

| Feature | Current | Enhancement Needed |
|---|---|---|
| **Work Orders** | Generic case request with dynamic forms | Add appliance-specific fields: arch (upper/lower/both), number of stages, material type, rush priority level, expected ship date |
| **Kanban** | Plan-status focused (draft→completed) | Add production-specific pipeline columns: Scan Received → Design → Print → Post-Process → QC → Dispatch |
| **Billing** | Full invoicing but generic | Add per-arch/per-stage pricing, package deals (full case vs refinement), retainer pricing, remake credits |
| **Case Conversion** | Creates patient + phase + plan | Should also create production job entry automatically |
| **CRM Hub** | User/entity management | Add customer acquisition source, contract terms, pricing tier (standard/premium/enterprise) |

---

## Proposed Development Roadmap

### Phase 1 — New Roles & Production Foundation
**Database changes:**
- Extend `app_role` enum: add `customer_agent`, `coordinator`, `accounts`, `sales`, `production`, `dispatch`, `designer`
- Create `production_jobs` table: id, case_request_id, patient_id, job_type (aligner/retainer/splint/model), arch (upper/lower/both), stage_count, material, current_stage, assigned_to (designer/technician), priority, expected_ship_date, actual_ship_date, notes, batch_id, created_at
- Create `production_stages` table: id, job_id, stage_name, status (pending/in_progress/completed/failed), started_at, completed_at, completed_by, notes, qc_status
- Create `shipments` table: id, job_ids (array), courier_name, tracking_number, ship_date, delivery_date, destination_address, status, recipient_name, notes

**Code changes:**
- Update `useRole.tsx` to support new roles
- Update `ProtectedRoute.tsx` with role-based guards (not just admin)
- Update `Sidebar.tsx` with role-specific navigation
- Update `Index.tsx` to route each role to their appropriate dashboard

### Phase 2 — Production Job Board & Pipeline
**New pages:**
- `ProductionJobEntry.tsx` — Form to create/edit production jobs with appliance details, material selection, stage setup
- `ProductionPipeline.tsx` — Kanban-style board with production-specific columns, drag-and-drop stage progression, technician assignment
- `ProductionDashboard.tsx` — Overview for production role: today's jobs, overdue items, throughput metrics

**Leverage existing:**
- Reuse `GlobalKanban.tsx` pattern for drag-and-drop
- Reuse preset engine for material presets, appliance type presets
- Reuse notification system for stage-completion alerts
- Reuse audit logging for production stage changes

### Phase 3 — Dispatch & Shipping
**New pages:**
- `DispatchDashboard.tsx` — Jobs ready for dispatch, create shipments, batch by destination
- `ShipmentDetail.tsx` — Tracking info, delivery confirmation, print shipping label

**Leverage existing:**
- Print engine for shipping labels/packing slips
- Notification system for dispatch alerts to customers
- CRM Hub for destination address lookup

### Phase 4 — Role-Specific Dashboards
- **CustomerAgentDashboard** — Incoming cases, triage queue, customer communication, escalation
- **AccountsDashboard** — Financial-only view: invoices, receipts, expenses, aging, P&L
- **SalesDashboard** — Leads, quotations, targets, conversion pipeline
- **DesignerDashboard** — Design queue, assigned cases, revision history

### Phase 5 — Enhanced Billing for Aligner Labs
- Per-arch pricing (upper/lower/both with different rates)
- Stage-based pricing (per-aligner pricing model)
- Package pricing presets (full case, refinement, retainer-only)
- Remake/redo credit system
- Quotation builder with validity period and customer acceptance
- Auto-generate invoice from completed production job

### Phase 6 — QC, Inventory & Analytics
- QC checklist per production stage with pass/fail
- Material catalog with stock tracking
- Auto-deduct materials on job completion
- Analytics dashboard: production throughput, defect rates, revenue trends, customer-wise analysis, turnaround time distribution

---

## Architecture Leverage (What Carries Over)

| Existing Infrastructure | Reuse For |
|---|---|
| RLS + `can_access_patient` | Extend to `can_access_job` for production access control |
| Preset engine | Material presets, appliance type presets, QC checklist templates |
| Notification system | Stage completion alerts, dispatch notifications, payment reminders |
| Print engine | Shipping labels, packing slips, production job cards |
| Communication hub | Customer-agent conversations, design revision discussions |
| Audit logging | Production stage changes, QC results, dispatch events |
| CRM Hub | Customer tiers, contract terms, sales pipeline |
| Kanban (DnD) | Production pipeline visualization |
| Asset management | Design files, 3D scans, photos per production job |
| Real-time subscriptions | Live production board updates |

**Estimate: ~70% of existing infrastructure is directly reusable.** The core additions are 3 new tables, 7 new role values, and ~8 new pages.

---

## Recommended Starting Point

Start with **Phase 1 + Phase 2** (roles + production job board) since the production pipeline is the backbone of any aligner lab. This transforms the platform from a generic lab management tool into an aligner-specific manufacturing system. Each subsequent phase can be built incrementally.

