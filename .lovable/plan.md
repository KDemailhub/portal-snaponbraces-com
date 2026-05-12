## What I'll fix

### 1. Dashboard grid icon doesn't navigate
In `src/components/Sidebar.tsx` (line ~348), the `LayoutGrid` `<Link to="/dashboard">` is **nested inside a `<button>` parent** whose click opens the Projects slide-out. The button's click handler fires (in addition to the link), the pane opens, and the user perceives "nothing happened" or gets redirected back.

**Fix:** Stop propagation on the grid `<Link>` (and on the badge button). Convert the outer container from a clickable `<button>` to a plain `<div>` with the Projects-name span being the only thing that opens the pane. Verify the dashboard route actually loads by adding a 200ms toast/log on first render of `/dashboard` while testing.

### 2. Recents duplicated + not clickable inside Command Hub search
Two surfaces show "recent" today:
- Global top strip: `RecentlyViewedStrip` (chips with X)
- Inline dropdown: `HubLiveSearch` Recents section

In `HubLiveSearch.handleSelect`, when a `recent` of kind `record` (a patient) is clicked, it falls through `if (r.route) navigate(r.route)` — patient recents have **no route stored**, so the click is a no-op.

**Fixes:**
- Remove the duplicate inline "Recents" section from `HubLiveSearch` whenever the global `RecentlyViewedStrip` is visible on the same page (Command Hub mounts inside the Layout that already renders it). Keep the catalogue/Next-step suggestions; only the Recents list is dropped.
- As a safety net, repair `handleSelect` for `recent` of kind `record`: derive a route (`/patient/:id` for patient, `/billing/:id` for invoice, etc.) so all historical entries remain clickable.

### 3. Patient Portal – mobile-friendly + aligner-forward
Today the portal renders an 11-tab `TabsList` that wraps awkwardly on phones. Aligner tracking is buried as one tab among many.

**Restructure (frontend only, no schema changes):**
- Replace the flat tab list with a **3-section hub**:
  1. **Today** (default landing) — NextStepsCard + the active **Aligner Tracker** card (current aligner #, days to next change, big "Confirm change" CTA, mini progress bar).
  2. **My Care** — accordion containing Appointments, Plans, Procedures, Notes, Progress photos.
  3. **Docs & Money** — accordion containing Consents, Invoices, Receipts.
- A bottom sticky bar on mobile (`<sm`) with three icons: Today · My Care · Docs. Desktop keeps a compact horizontal sub-nav.
- Notifications/Alerts moves into the header flyout (already present via `PortalNotificationsFlyout`) — drop the separate "Alerts" tab.
- Aligner Tracker reuses `PatientAlignersTab` but in a condensed "summary card" mode (props: `variant="summary"`); the full management view opens on tap.

### 4. Patient updates wired across the app
Audit each write the patient can perform from the portal and confirm it broadcasts a realtime event the staff side already listens to:
- Aligner confirm → `aligner_changes` update (already triggers `useRealtimePatient`)
- Appointment reschedule/cancel → `appointments` update (verify subscription on `GlobalKanban` / `AppointmentCalendar`)
- Progress photo upload → `patient_files` insert (verify on `PatientDetail` Assets tab)
- Consent signature → `consent_signatures` insert (verify Inbox card)

Add any missing `ALTER PUBLICATION supabase_realtime ADD TABLE …` for tables not yet in the realtime publication, and add the matching `.channel().on('postgres_changes', …)` on the staff page that needs it. Tables already in the publication will be reused.

### 5. Fine-grained RBAC overrides for patient / clinic / staff roles
Today `AdminRolePermissions` already supports grant/deny/inherit at the `module.action[.resource]` level. The gap is **coverage**: the `permissions` catalogue table doesn't yet expose feature-level keys for the patient-facing surfaces (e.g. `appointments.create.self_book`, `clinical.view.notes`, `aligner.confirm.self`, `assets.upload.progress_photo`, `consents.sign.own`).

**Migration:** Insert the missing permission rows; seed sensible defaults per role:
- `patient`: grant `appointments.create.self_book`, `aligner.confirm.self`, `assets.upload.progress_photo`, `consents.sign.own`, `invoicing.view.own`, `clinical.view.notes`(scoped own)
- `clinic`: inherit doctor defaults minus `critical_transitions.administer` etc.; can be overridden in the matrix
- `doctor` / `coordinator` / etc.: unchanged; remain editable

The existing `PermissionMatrixDialog` (per-user) and `AdminRolePermissions` (per-role) editors automatically pick up the new permission rows — no UI rewrite needed. Add a small "Patient" tab to `AdminRolePermissions` so the patient role is treated as a first-class editable role.

Wire client checks at the call sites that currently hard-code role checks: e.g. in `PatientPortal` aligner confirm button use `permissions.can('aligner', 'manage', 'self')` instead of `isPatient`, so an admin override (deny) takes effect.

### 6. Full sweep verification (no code, just checks I'll run)
- `scripts/lint-project-surfaces.mjs` — already passing baseline; rerun.
- Click test in preview: sidebar grid → /dashboard loads; Command Hub recent → patient detail loads; mobile viewport → Patient Portal renders without overflow.
- Realtime test: open staff Kanban + patient portal, reschedule from portal, watch Kanban card move within 1s.

## Files touched (estimate)
- `src/components/Sidebar.tsx` (event-propagation fix)
- `src/components/hub/HubLiveSearch.tsx` (drop duplicate Recents + route fallback)
- `src/pages/PatientPortal.tsx` (restructure to 3-section hub)
- `src/components/aligner/PatientAlignersTab.tsx` (add `variant="summary"` path)
- `src/components/PatientPortalBottomNav.tsx` (new, sm-only)
- `src/hooks/usePermissions.tsx` (no logic change; just new keys flow through)
- 1 SQL migration adding permission rows + default `role_permissions` for `patient`/`clinic`
- A handful of call sites that swap `isPatient` for `permissions.can(...)`

## Risks
- Restructuring the Patient Portal will move tabs the user is used to; the bottom-nav mapping plus the "My Care" / "Docs" accordions are designed to preserve discoverability.
- Adding permission rows means existing patient/clinic users may suddenly need explicit grants. The migration seeds defaults so behaviour stays the same on day 1.
