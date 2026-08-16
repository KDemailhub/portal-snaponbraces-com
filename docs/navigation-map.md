# Navigation map — reference material

Regenerated from code on 2026-08-14. Nav labels are verbatim from
`src/components/Sidebar.tsx`; button/tab labels are verbatim from the page and
dialog components; paths and role lists are verbatim from the `ProtectedRoute`
gates in `src/routes/_shell/*.tsx`. Groups appear in sidebar order.

Role vocabulary:

- **Global roles** (`user_roles.role`): `admin`, `user`, `lab`, `clinic`,
  `doctor` (a.k.a. `dentist` in sidebar flags), `production`, `coordinator`,
  `dispatch`, `designer`, `customer_agent`, `accounts`, `sales`,
  `receptionist`, `patient`. An account with **no** `user_roles` row is denied
  everywhere (`has_permission` returns false).
- **Org roles** (`entity_users.role`, resolved by `public.org_role_of`):
  `owner`, `admin`, `manager`, `member`, `viewer`. A membership held against a
  clinic/lab/doctor record is capped at `member`; only a membership held
  directly against the organisation (`entity_id IS NULL`) confers
  `owner`/`admin`.
- Every screen is additionally gated by **module enablement**
  (`public.org_module_enabled`). A disabled module denies before permissions are
  consulted — in the sidebar, in the route guard and inside `has_permission`.
  The relevant module is named in each group heading.
- "Global roles: all" below means the route has no `allowedRoles` gate; content
  is still row-filtered by RLS / `can_access_patient`.

---

## HOME (top of sidebar, no group heading)

| Path | Nav label | Global roles | Org roles | Primary actions (exact label) | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/` | Home | all | all | role-specific tiles | — | tile target |
| `/command` | Command Center | all except `patient` | all | intent search box | — | target screen of the intent |
| `/inbox` | Inbox | all | all | `Clear`, `Attach to…`, `New session from`, `Save`, tabs `Pending`, `Attached`, `Archived` | `Attach to…` needs a project to attach the capture to | stays |
| `/inbox?view=all` | Inbox — All Users | `admin` | `owner`, `admin` | same as Inbox | platform admin | stays |
| `/notifications` | Notifications | all staff + `lab`, `clinic`, `doctor`, `user` | all | `Mark all read`, tabs `All`, `Unread`, `Cases`, `Billing`, `Msgs` | at least one unread for `Mark all read` | stays |
| `/tools` | Tools | all | all | `Open` | tool assigned to the caller (`can_use_tool`) | `/tools/$slug` |
| `/tools/$slug` | (deep link) | assigned users | all | `Full screen` | tool assignment | stays |
| `/profile` | My Profile | all | all | `Copy`, `Cancel` | — | stays |

## PROJECTS — module `clinical` (Kanban: module `kanban`; Assets: module `assets`)

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/dashboard` | Projects | `admin`, `coordinator`, `doctor`, `customer_agent`, `sales`, `receptionist`, `accounts`, `lab`, `clinic`, `user` | all (rows filtered by `can_access_patient`) | `Active`, `Archives`, `Clear Filters`, grid/list toggle, row `Restore`, row delete | for non-admins, a `user_assignments` row that resolves to projects | `/patient/$id` |
| `/patient/$id` | (row click) | all except `patient` (then `can_access_patient`) | all | tabs `Workbench`, `Clinical`, `Assets`, `Billing`, `Aligners`, `More`; `Create Case`, `Edit Case Info`, `Save`, `Discard`, `Share`, `Snap QR`, `Graph`, `Network`, `Add Phase`, `Add` (remark), `New Job`, `Open visit`, `Print`, `Collapse all` | project access; `New Job` needs production module enabled; `Open visit` needs an appointment | stays / `/production/new` / `/visit/$appointmentId` |
| `/kanban` | Kanban Board | `admin`, `coordinator`, `customer_agent`, `sales`, `doctor`, `receptionist`, `accounts` | all | project ledger rows (read-only list) | — | `/patient/$id` |
| `/kanban/board` | (from Kanban) | `admin`, `coordinator`, `customer_agent`, `sales` | all | tabs `Plans`, `Case Queue`, `Aligners`; `Hold`, card drag, grid/list toggle | a case request in the matching state | `/work-order/$id` |
| `/submitted-cases` | Submitted Cases | `admin`, `coordinator`, `doctor`, `customer_agent`, `sales`, `receptionist`, `lab`, `clinic`, `user` | all | `CSV`, grid/list toggle, row open | a submitted case request | `/case-submission/$id` |
| `/case-submission` · `/case-submission/$id` | (from Submitted Cases) | same as above | all | `Library`, `Hold`, `Discard` | request must not already be converted | `/patient/$id` of the created project |
| `/case/$patientId` | Case Graph (only shown when the caller can see ≥1 project) | `admin`, `coordinator`, `doctor`, `customer_agent`, `sales`, `receptionist`, `lab`, `clinic`, `user` | all | `Network`, node click | a project | node's screen |
| `/network` · `/network/browse` · `/network/$patientId` | Workspace Network | all except `patient` | all | `CareFlow view`, node click | — | node's screen |
| `/graph` · `/graph/$patientId` | (off-nav; superseded by `/network`) | all | all | node click | — | node's screen |
| `/assets` | Global Assets | `admin`, `coordinator`, `production`, `designer`, `customer_agent`, `lab`, `clinic`, `doctor`, `user` | all | `Add Tag (n)`, grid/list toggle, download | download requires `get_asset_access_policy` to permit it | stays |

## SCHEDULE — module `clinical`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/appointments` | Appointments | `admin`, `coordinator`, `receptionist`, `doctor` | all | `Today`, `Check In`, `Change`, `Reject`, `Cancel`, day/week/month/list views | `Change`/`Reject` need a pending change request; `Check In` needs a confirmed appointment today | stays |
| `/visit/$appointmentId` | (from calendar) | `admin`, `coordinator`, `receptionist`, `doctor` | all | tabs `Treat`, `Chart & findings`, `Overview`, `Files`; `Add procedure`, `Finish` | a confirmed appointment; `Finish` needs the closeout form | `/patient/$id` |

## CLINICAL — module `clinical` (no sidebar entries by design; reached from a project, the Catalogue, or cmd-K)

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/clinical-notes` · `/clinical-notes/$patientId` | (deep link) | `admin`, `coordinator`, `doctor` | all | `Print` | project access | stays |
| `/plan/$id` | (from a project) | `admin`, `coordinator`, `doctor` | all | `Edit`, `Cancel`, `Save as Template`, `Sync section names`, `Add`, `Add Row`, `Row`, `Upload`, `Library`, `Assign Stage (n)`, `Remove`, `Open`, `Publish` | editing needs `?edit=1`; `Create estimate` (from the options panel) needs a selected plan option and never modifies a sent/approved estimate | stays / `/billing/estimate/$estimateId` |
| `/procedures/$patientId` | (from a project) | `admin`, `coordinator`, `doctor` | all | `Cancel`, record procedure, `Bill procedures` (Unbilled register) | billing needs completed, unbilled procedures and appends only to a DRAFT invoice | `/billing/$invoiceId` |
| `/consent-forms` | (off-nav; Catalogue is canonical) | `admin`, `coordinator`, `receptionist`, `doctor` | all | `New Template`, `Render`, `E-sign`, `Print`, `Download HTML`, `Save as new`, `Bulk edit (Excel)` | rendering needs a template and a project | stays |
| `/preset-forms` | (off-nav; Catalogue is canonical) | all (admin in practice) | `owner`, `admin` | preset editor fields | — | stays |
| `/work-order/$id` | (chip deep link) | `admin`, `coordinator`, `doctor`, `customer_agent`, `sales`, `production`, `designer`, `lab`, `clinic`, `user` | all | tabs `Details`, `Communication`, `History`, `Invoice`; `Generate Invoice` | `Generate Invoice` needs a completed job with no invoice yet | `/billing/$invoiceId` |

## OPERATIONS — modules `production`, `dispatch`, `assets`, vendor capability

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/production` | Production Board | `admin`, `production`, `coordinator`, `designer`, `dispatch`, `accounts`, `customer_agent` | all | tabs `Pipeline`, `Shipments`; `List`, `Kanban`, `New Job` / `New job` | `New Job` needs a project | `/production/new` |
| `/production/new` | (from `New Job`) | `admin`, `production`, `coordinator` | all | job form save | a project and a production stage set | `/production/$id` |
| `/production/$id` · `/production/job/$id` | (row click) | same as Production Board | all | stage strip advance, back arrow | the stage must be the active one | stays |
| `/dispatch` | Dispatch | `admin`, `dispatch`, `coordinator`, `production`, `accounts`, `customer_agent` | all | shipment rows, status change controls | a completed job or lot to ship | stays |
| `/inventory` | Inventory | `admin`, `production`, `coordinator`, `dispatch`, `accounts` | all | tabs `Catalog (n)`, `Transactions`; `Add Item`, `Add item`, grid/list toggle | a transaction needs stock on hand | stays |
| `/analytics/vendors` | Vendor Performance | `admin`, `accounts`, `coordinator` | all | date-range filters (read-only) | at least one vendor order | stays |
| `/analytics` | (off-nav) | `admin`, `accounts`, `coordinator` | all | `Refresh`, `Vendor performance →`, tabs `Financial`, `Clinical`, `Production`, `Aligners`, `Operations` | — | stays / `/analytics/vendors` |

## FINANCE / BILLING (expandable "Billing" block) — module `invoicing`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/billing` | Invoices | `admin`, `accounts`, `sales`, `coordinator`, `customer_agent`, `receptionist`, `lab`, `clinic`, `doctor`, `user` | all | `Clear filters`, grid/list toggle, row open | — | `/billing/$invoiceId` |
| `/billing?awaiting=1` | Awaiting reception (n) | same | all | row open | at least one awaiting invoice | `/billing/$invoiceId` |
| `/billing/new` | (from Invoices) | `admin`, `accounts`, `receptionist` | all | `Add Item`, `Save` | a project or client | `/billing/$invoiceId` |
| `/billing/$invoiceId` | (row click) | same as `/billing` | all | `Switch to Edit`, `Add Item`, `Remove`, `Save`, `Print`, `Delete`, tabs `Payments` / `Expenses`, `Save Receipt`, `Add Expense`, `Issue credit note` | view-only unless `?edit=true` **and** the role passes `canRecordPayment`/edit checks; `Add Item`/`Save` need status `draft` and `is_locked = false`; `Save Receipt` needs a balance due, is single-submit guarded and DB-deduplicated, and auto-creates a credit lot on overpayment; `Issue credit note` works on locked invoices | stays |
| `/billing/receipts` | Receipts | `admin`, `accounts`, `coordinator`, `lab`, `clinic`, `doctor`, `user` | all | filters, row open (read-only list) | — | `/billing/$invoiceId` |
| `/billing/expenses` | Expenses | `admin`, `accounts`, `coordinator` | all | `Add Expense`, `Add row`, row delete | `coordinator` is read-only | stays |
| `/billing/estimates` | Estimates | `admin`, `accounts`, `receptionist`, `sales` | all | stage filters, duplicate, delete, `Open invoice` | delete only on a draft estimate | `/billing/estimate/$estimateId` |
| `/billing/estimate/new` · `/billing/estimate/$estimateId` | (from Estimates) | `admin`, `accounts`, `receptionist`, `sales` | all | `Change`, `Add from catalog`, `Add`, save draft, share | a client; a sent/approved estimate is never edited — a fresh draft is minted | `/billing/$invoiceId` |
| `/storefront` | Storefront | `admin`, `accounts`, `receptionist`, `sales` | all | tabs `Products`, `Categories`; `New Estimate`, `Add`, `Add variant`, `Delete`, `Cancel` | a published product for `New Estimate` | `/billing/estimate/new` |
| `/finance` | Financial Ledger | `admin`, `accounts`, `coordinator` | all | tabs `Overview`, `Payment Aging`, `Client Ledger`, `Expense Breakdown` (read-only) | — | stays |
| `/finance/ledger` | Contribution Ledger | `admin`, `accounts` | `owner`, `admin` | claim / posting tables (read-only) | needs an active rate card and settlement term; postings currently accrue in **shadow** mode | stays |
| `/finance/rate-cards` | Rate Cards | `admin`, `accounts`, `clinic`, `lab` | `owner`, `admin` | tabs `Rate cards`, `Settlement terms`; `Save terms`, `Cancel` | a party (clinic/doctor/lab/company) to attach the card or term to | stays |

## PEOPLE — modules `communications`, `crm`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/messages` | Messages | all staff + `lab`, `clinic`, `doctor`, `user` | all | tabs `Project (n)`, `Direct (n)`, `All`; `New Message` | a recipient | stays |
| `/crm` | CRM Hub | `admin`, `sales`, `customer_agent`, `coordinator` | all | tabs `Profile`, `Projects (n)`, `Billing (n)`, `Ledger`, `Links (n)`, `Assets (n)`, `Activity`, `Chat (n)`; `Edit`, `Save`, delete | `customer_agent` and `coordinator` are read-only | stays or linked record |

## ADMIN → Workspace

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/workspace-setup` | Workspace Setup | `admin`, or any organisation `owner`/`admin` on an ordinary global role | `owner`, `admin` | tabs `Organisations`, `People`, `Access & Roles`, `Records`, `Identity Links` (only `Organisations` renders for a non-platform-admin); step strip `1. Organisation → 2. Owner → 3. People → 4. Access` | the four platform tabs need `admin`; every tab is the existing screen, unchanged | stays (tab is `?tab=`) |
| `/team` | (off-nav — tab `?tab=people`) | `admin` (`settings.administer`) | `owner`, `admin` | change role, granular permissions, password reset, `Cancel` | creating a user needs an explicit valid global role; a failure after auth-user creation is rolled back | stays |
| `/organisations` | (off-nav — tab `?tab=organisations`) | `admin`, organisation `owner`/`admin` | `owner` (own org only) | `New organisation` → dialog `Create organisation` / `Cancel`; row open | name required; kind picks the conservative default module set; creating an organisation is platform-admin only | `/organisations/$id` |
| `/organisations/$id` | (row click) | `admin` | `owner` of that org | tabs `Profile`, `People`, `Access`, `Finance`, `Modules`, `Activity`; `Add person` → dialog `Cancel` / submit | `Add person` refuses to complete when the result would be zero effective project access; elevated roles need platform-admin approval; People shows each person's visible-project count via `can_access_patient`; Access flags assignments resolving to nothing | stays |
| `/admin/assignments` | (retired) | `admin` | — | — | — | redirects to `/organisations` |
| `/admin/signup-requests` | Signup Requests | `admin` | `owner`, `admin` | approve / request info / reject dialogs, `Cancel` | a pending request | stays |
| `/admin/roles` | (off-nav — tab `?tab=access`) | `admin` | `owner`, `admin` | `New custom role`, clone, `Create`, `Cancel` | — | stays |
| `/admin/permissions-matrix` | (off-nav — linked from the Access tab) | `admin` | `owner`, `admin` | toggle cells | `admin` short-circuits the matrix; role-less accounts are denied everywhere | stays |
| `/settings` | (off-nav — tab `?tab=records`) | `admin`, module `settings` | `owner`, `admin` | tabs `Doctors`, `Clinics`, `Labs`, `Companies`; `Add`, `Cancel` | — | stays |

## ADMIN → Catalogue & Templates

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/catalog` | Catalogue (Bulk I/O) | `admin` | `owner`, `admin` | tabs `Overview`, `Unresolved`; `Scan for duplicates`, `Backfill missing codes`, `Merge duplicate(s)`, `Keep all existing`, `Skip all`, `Apply changes`, `Cancel` | merge needs at least one detected duplicate group | stays |
| `/notification-settings` | Notif. Templates | `admin` | `owner`, `admin` | `Add`, `Save`, delete | a template only fires if its key matches an emitted event | stays |
| `/admin/visual-guides` | Visual Guides | `admin` | `owner`, `admin` | `Preview`, `Save`, `Restore`, show `deleted` | — | stays |
| `/admin/automation` | (off-nav) | `admin` | `owner`, `admin` | tabs `Rules (n)`, `Events (n)`, `Runs (n)`, `Dead-letter (n)`, `Keys (n)`; `Run dispatcher now`, `Refresh`, `Retry`, `Mark resolved`, `Settings` | a rule must listen for an emitted event key | stays / `/settings` |

## ADMIN → Knowledge — module `knowledge`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/knowledge-base` | Knowledge Base | `admin` + `knowledge.administer` | `owner`, `admin` | `Ingest text`, re-index, delete | — | stays |
| `/agent/ingest` | Knowledge Engine | `admin` + `knowledge.administer` | `owner`, `admin` | `Ingest into brain`, `Save`, `Cancel`, re-ingest, delete | a source document | stays |

## ADMIN → Monitoring — modules `audit`, critical-transitions capability

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/health` | System Health | `admin` | `owner`, `admin` | `Re-check` | — | stays |
| `/admin/data-quality` | Data Quality | `admin` | `owner`, `admin` | reconciliation panel, unbilled register, unquoted register (read-only + register actions) | register actions need an unbilled procedure / unquoted plan option | linked record |
| `/admin/identity` | (off-nav — Workspace Setup tab `?tab=identity`) | `admin` | `owner`, `admin` | `Refresh`, `Link`, `Ignore` | a row in the identity review queue | stays |
| `/admin/critical-transitions` | Critical Transitions | roles with the `critical-transitions` capability | `owner`, `admin` | alert list (read-only) | an open alert | stays |
| `/audit-logs` | Activity Logs | `admin`, `coordinator`, `production`, `designer`, `dispatch`, `accounts`, `customer_agent` | all | tabs `Recent`, `Archived`, filters | — | stays |
| `/admin/ai-usage` | (off-nav) | `admin` | `owner`, `admin` | `Refresh`, `Save cap` | — | stays |
| `/admin/share-audit` | (off-nav) | `admin` | `owner`, `admin` | share-link view log (read-only) | an active share link | stays |

## ADMIN → Data

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/exports` | Backup & Restore | `admin` | `owner`, `admin` | export bundle (with `manifest.json` checksums), restore modes | restore requires a bundle whose checksums verify | stays |
| `/archives` | Archives | `admin` | `owner`, `admin` | `Delete (n)`, `Restore` | an archived row | stays |
| `/admin/tools` | Tools Library | `admin` | `owner`, `admin` | `Add Tool`, edit, archive, open, `Cancel` | — | `/tools/$slug` |

---

## Screens that exist but are NOT reachable from navigation

Reachable by URL, deep link, cmd-K, or an in-page link only.

| Path | Why it is off-nav |
|---|---|
| `/search` | opened by the sidebar search box / cmd-K (`Search`, `Similar`), not a nav row |
| `/command/classic` | redirects to `/command`; legacy bookmark target |
| `/graph`, `/graph/$patientId` | superseded by `/network` |
| `/network/browse`, `/network/$patientId` | reached from `/network` |
| `/clinical-notes`, `/clinical-notes/$patientId` | reached from a project |
| `/consent-forms`, `/preset-forms` | Catalogue is the canonical CRUD surface |
| `/procedures/$patientId`, `/plan/$id`, `/visit/$appointmentId`, `/work-order/$id`, `/production/new`, `/production/$id`, `/production/job/$id`, `/case/$patientId`, `/case-submission/$id` | per-record deep links |
| `/billing/new`, `/billing/$invoiceId`, `/billing/estimate/new`, `/billing/estimate/$estimateId` | reached from the Billing lists |
| `/analytics` | only `/analytics/vendors` is linked in the sidebar |
| `/admin/ai-usage`, `/admin/share-audit`, `/admin/automation` | admin utilities, no nav entry |
| `/kanban/board` | reached from `/kanban` |
| `/home` | duplicate landing page of `/` |
| `/inbox/next`, `/inbox/all` | redirects to `/inbox?view=next` / `?view=all` |
| ~~`/client-dashboard`, `/doctor-dashboard`, `/user-dashboard`~~ | **RETIRED 16 Aug 2026** — redirect stubs deleted; nothing linked to them. The role landings themselves live on at `/home` (RoleHome). |
| `/production/pipeline` | redirects to `/production?view=kanban` |
| `/admin/assignments` | redirects to `/organisations` |
| `/tools/$slug` | reached from `/tools` or Tools Library |
| Public token screens: `/b/$token`, `/book/$token`, `/p/$token`, `/phase/$token`, `/journey/$token`, `/report/$token`, `/estimate/$token`, `/snap/$token`, `/v/$id`, `/aligner-confirm`, `/email-unsubscribe`, `/unsubscribe`, `/kiosk` | unauthenticated by design; shared by link or email |
| `/auth`, `/reset-password`, `/install`, `/admin-activate` | pre-login and one-time bootstrap |

## Nav items that lead somewhere incomplete

| Nav label | Path | State |
|---|---|---|
| Contribution Ledger | `/finance/ledger` | Works; one live posting exists (shadow mode). Empty for parties with no settlement term. |
| Rate Cards | `/finance/rate-cards` | Works; `Settlement terms` tab is the only place terms can be created. One live rate card + one term exist. |
| Storefront | `/storefront` | Screen works but the product catalogue is empty in live data, so `New Estimate` has nothing to pick. |
| Case Graph | `/case/$patientId` | Rendered in the sidebar only when the caller can see at least one project; hidden (not broken) otherwise. |
| Vendor Performance | `/analytics/vendors` | Visible only with the `vendor-performance` capability; empty until vendor orders exist. |
| Clinical (section) | — | The section renders no rows by design; clinical screens are reached from a project, the Catalogue, or cmd-K. |
| (retired) Admin → Assignments | `/admin/assignments` | Redirects to `/organisations`; old bookmarks land on the redirect. |
