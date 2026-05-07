# Floating Dock, Permissions Matrix & Cross-Module Wiring Sweep

Three connected workstreams. Steps 1–2 fix the concrete issues you flagged; Step 3 is the full integration pass to make the app feel like one product instead of stitched modules.

---

## 1. Fix the FAB / Quick-Find overlap

**Symptom (your screenshot):** the green `+` Capture FAB sits on top of the "Quick find" pill because both are anchored to `bottom-4 right-4`.

**Cause:** `MiniHubPill` is positioned independently (`fixed bottom-4 right-4`) and `FloatingDock` already passes a custom offset class, but the Pill ignores it on its collapsed state because the inline `className` is overridden by the component's own `bottom-4 right-4` in the wrapper div.

**Fix:**
- In `MiniHubPill`, drop the hard-coded `bottom-4 right-4` so the parent-supplied offset (`!bottom-[calc(var(--tabbar-h,0px)+72px)] !right-4`) actually wins.
- Move the Pill ABOVE the FAB stack (Pill = `bottom + 60px` so it sits where "Quick find" appears in the screenshot, FAB stays at `bottom-12px`).
- Add `z-index: 30` to the Pill (currently 40 — collides). FAB stays z-30; Pill goes z-20 so the FAB's tap target is never blocked.
- On mobile (`<768px`) keep current behaviour: Pill hidden, "Find" lives inside the dock.

Result: the `+` button sits cleanly below the Quick-find pill instead of being covered.

---

## 2. Permissions Matrix — make it real, role-default editable

### What's wrong today
- `permissions` table has 107 rows but only **per-action** granularity for most modules. There is no row for inventory, knowledge-base, vendor, kanban-export, critical-transitions, etc., so admins literally cannot grant/deny those things.
- `PermissionMatrixDialog` is per-USER overrides only — admins cannot edit a ROLE's defaults from the UI. Today they have to write a SQL migration to change "what a Receptionist sees by default."
- `AdminPermissionsMatrix` is read-only and doesn't surface resource-level rows.
- `PermissionMatrixDialog` MODULE_ORDER is missing: `inventory`, `knowledge`, `vendor`, `analytics`, `tools`. So those toggles don't even render.

### Plan

**A. Expand the permissions catalogue (DB migration)**  
Add the missing modules + their action rows so the matrix has cells to click:
- `inventory` (view/create/edit/delete/export/administer)
- `knowledge` (view/create/edit/delete/administer)  ← Knowledge Base ingest
- `vendor` (view/create/edit/approve/delete + already-existing `manage`) — replaces the loose `vendor.manage`
- `analytics` (view/export)
- `appointments` (view/create/edit/delete/export)
- `tools` (view/administer)
- `critical_transitions` (view/export)
- Resource rows for invoicing (`credit_note`, `refund`), production (`outsource`, `lot`), clinical (`procedures`, `notes`, `findings`), inventory (`vendor_cost`, `lot_audit`).

**B. New page `Settings → Roles & Permissions`** (admin-only)  
Replaces `AdminPermissionsMatrix` (read-only) with a full editor:
- Tabs: **Role defaults** | **User overrides** | **Audit log of changes**
- **Role defaults tab:** 13 roles down the left, modules×actions grid on the right. Click cell → grant/deny/none. Save → diff against `role_permissions`, INSERT or DELETE rows, write `audit_logs` entry per change.
- Resource-level expansion (chevron) like the user dialog.
- "Clone from role" button (e.g. start a new "Lab QA" preset by cloning Production).
- "Add custom role" — currently `app_role` is a Postgres ENUM, so adding a new role at runtime requires `ALTER TYPE`. We'll instead introduce a `custom_roles` table (label + base role) so admins can create variants; permissions still attach via `role_permissions.role` using a synthesized text key. (Existing enum roles untouched, so no breaking change.)

**C. Make `PermissionMatrixDialog` complete**  
- Drive `MODULE_ORDER` from the `permissions` table itself (no hard-coded array).
- Drive `ACTION_ORDER` the same way per-module.
- Add the missing templates: "Receptionist + Billing", "Designer + Vendor Read", "Coordinator full read".
- Show role default chip per row so admins see "default Grant" vs "default Deny" before overriding.

**D. Wire `Can` and `usePermissions` to the new modules**  
Add the new modules to the `PermModule` union and update every `<Can>` site that today uses `||` flags (Sidebar, MoreDrawer, BottomNav, FloatingDock, RoleHome, page-level guards) to call `can('inventory','view')`, `can('knowledge','administer')`, etc. — collapsing the role-flag duplication into one server-truth path.

---

## 3. Cross-module integration sweep

Goal: remove the "patchy" feel by making every patient-touching event flow through the **same relational spine** (`patient_id` = project id) with consistent chips, jumps, and notifications. Below is what I found scanning the code, grouped by the seam where things break.

### 3.1 Patient ⇄ Plan ⇄ Production ⇄ Dispatch ⇄ Inventory
- ✅ `CreateInvoiceFromPlanButton` and the trigger `auto_create_invoice_on_job_completion` are in. Need a regression test (one is missing) so future migrations don't silently break the chain.
- ❌ Production job completion does NOT push a row into the patient timeline `patient_events` even though billing fires. Add an event so the Patient → Timeline tab shows "Production complete · Job #123" with a chip that jumps to `?tab=production`.
- ❌ Dispatch shipment marked delivered does NOT close the matching job's `delivered_at`. There are two writers (`dispatch.service` + manual `production_jobs` update) — consolidate behind one `markDelivered(shipmentId)` helper.
- ❌ Inventory: when a `device_lot` is consumed by a production job, no link is written to `entity_links`, so the Patient → Lots widget doesn't render. Add link on consume.

### 3.2 Clinical ⇄ Plan ⇄ Procedures ⇄ Consents
- ❌ `ProcedureExecutionInline` writes to `clinical_procedures` but never resolves which `treatment_plan_id` it belongs to, so the Plan view doesn't reflect "executed". Add `plan_id` capture from URL and persist.
- ❌ Consent signed via `ConsentSignDialog` does not auto-attach to the active plan/phase — surface as Plan timeline chip.
- ❌ AI parsed clinical proposal ("ai-capture-review") cannot apply directly into Plan; "Apply" only writes findings. Add a "Apply as plan revision" path.

### 3.3 CRM Hub ⇄ Patient ⇄ Vendor ⇄ Communications
- ❌ CRM Hub Vendor tab does not link out to the new `/admin/vendor-performance` page (we wired the sidebar entry but not the contextual jump from a vendor card).
- ❌ Communications: external messages (WhatsApp, email) land in `communications` but most don't carry `patient_id`, so they don't appear on the patient strip. Backfill via `patient_id` resolver + enforce on insert via trigger.

### 3.4 Appointments ⇄ Receptionist ⇄ Kiosk ⇄ Patient
- ❌ Kiosk check-in writes `kiosk_checkins` but does not flip the appointment to "checked_in". Wire trigger.
- ❌ Receptionist's Inbox lacks "Today's check-ins" tile. Add in `useInbox`.

### 3.5 Knowledge Base ⇄ Brain Widget ⇄ Suggest References
- ❌ `kb-ingest` works from the new admin page, but `BrainQueryWidget` and `SuggestReferencesButton` still call `kb-query` with no `module_tag` filter, so a clinical question retrieves dispatch SOPs. Pass current `moduleTagForRoute(pathname)` into the query.
- ❌ Knowledge documents have no per-role visibility — needs `visible_roles text[]` column + RLS, mirroring `visual_guides`.

### 3.6 Quick Capture ⇄ Inbox ⇄ AI Review
- ❌ Inbox row "Review with AI" action still missing on `CaptureCard` (it's only on the dedicated review page). Add the action so a coordinator can triage from the inbox without opening the row.
- ❌ When AI review classifies a capture as e.g. "billing receipt", "Apply" jumps to capture detail not Billing. Wire deep-link.

### 3.7 Notifications & Proactive Nudges
- ✅ Dismiss path now exists.
- ✅ Client-side direct `notifications.insert()` calls in `aligner.ts`, `CommunicationHub` (@mentions), and `AlignerManageWidget` (lifecycle + refinement) routed through `notify()` so per-user template settings + email pipeline apply. Server `event-dispatcher` and `agent-pulse-monitor` continue to write directly with service-role; OK because they already centralize fan-out logic.

### 3.8 Redundancies / contradictions found
- Two helpers for "is this user a clinic side?" (`isClient` in useRole vs `isClinical` flag in Sidebar) — collapse to `useRole().isClient`.
- Two Patient timeline components (`LifecycleTimeline` and `PatientJourneyTimeline`) drifting in event types. Merge to one with mode prop.
- `production_jobs.status` and `device_lots.stage` overlap when a job has lots — pick one as source of truth (recommend job.status, derive lot.stage).
- `Settings.tsx` and `AdminAutomation.tsx` both expose feature flags — consolidate to Settings.

### 3.9 Bugs noticed in passing
- `Sidebar` "Critical Transitions" link routes to `/admin/critical-transitions` but route in `App.tsx` may be the alternate spelling — verify and align.
- `usePermissions` admin short-circuit set is `['*']` but `can(module, action, 'resource')` only checks `*` at top — works, but subsequent resource-deny checks could falsely return false; add admin guard at start of resource branch (defensive).
- `MiniHubPill` `HIDDEN_PREFIXES` includes `/admin-activate` but not `/admin/critical-transitions` etc — fine, but worth confirming we want the pill on admin pages.

---

## Execution order

1. **Step 1 (FAB overlap)** — 1 file (`MiniHubPill.tsx`) and one z-index nudge in `FloatingDock`. Ship first.
2. **Step 2 (Permissions)** — DB migration to expand catalogue → new `Settings → Roles & Permissions` page → refactor `PermissionMatrixDialog` to data-driven module list → swap `Can` callers off role flags onto `can()` for the new modules.
3. **Step 3 (Wiring sweep)** — tackle in this order: 3.1 (Plan/Prod/Dispatch/Inventory) → 3.2 (Clinical) → 3.4 (Appointments/Kiosk) → 3.6 (Quick Capture/Inbox) → 3.5 (KB) → 3.3 (CRM/Comms) → 3.7 (Notifications) → 3.8 (dedupe) → 3.9 (bugs).

Each item in Step 3 is small (<3 files) and independently testable; we can ship them in batches and you can stop at any point.

---

## Out of scope
- Patient-portal redesign.
- Adding new business modules.
- Replacing the role enum (we extend via `custom_roles` instead).
- Reworking realtime channels.
