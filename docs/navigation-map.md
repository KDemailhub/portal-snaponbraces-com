# Navigation map — reference material

Generated from the code, not from prose. Labels are copied verbatim from
`src/components/Sidebar.tsx` and from the page components; paths are copied from
`src/routes/`. Groups appear in sidebar order.

Role vocabulary used below:

- **Global roles** (`user_roles.role`): `admin`, `user`, `lab`, `clinic`,
  `doctor`, `production`, `coordinator`, `dispatch`, `designer`,
  `customer_agent`, `accounts`, `sales`, `receptionist`, `dentist`, `patient`.
- **Org roles** (`entity_users.role`, resolved by `public.org_role_of`):
  `owner`, `admin`, `manager`, `member`, `viewer`. Membership held against a
  clinic/lab/doctor record is capped at `member` — only a membership held
  directly against the organisation confers `owner`/`admin`.
- Every screen is additionally gated by **module enablement**
  (`public.org_module_enabled`). A disabled module denies before permissions are
  consulted, in navigation, in the route guard and in `has_permission`. The
  module for each group is named in the group heading.

---

## HOME (no group heading in sidebar)

| Path | Nav label | Global roles | Org roles | Primary actions (exact label) | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/` | Home | all | all | `Open the Command Center` | — | `/command` |
| `/command` | Command Center | all except `patient` | all | intent search box; `Classic view` | — | target screen of the intent |
| `/command/classic` | (not in nav) | all except `patient` | all | tile links | — | tile target |
| `/inbox` | Inbox | all | all | `Finish`, `Cancel` (reconciler rows), row link | a stale/half-provisioned invite for Finish/Cancel | stays on `/inbox` |
| `/inbox/all` · `/inbox?view=all` | Inbox — All Users | `admin` | `owner`, `admin` | same as Inbox | platform admin | stays |
| `/inbox/next` | (not in nav) | all | all | `Next` | at least one open inbox item | next item's screen |
| `/notifications` | Notifications | all | all | `Mark all read` | at least one unread | stays |
| `/tools` | Tools | all | all | tool tile | tool assigned to the caller (`can_use_tool`) | `/tools/$slug` |
| `/tools/$slug` | (deep link) | assigned users | — | tool-specific | assignment | stays |
| `/profile` | My Profile | all | all | `Save` | — | stays |

## PROJECTS — module `clinical` (Kanban board: module `kanban`)

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/dashboard` | Projects | all except `patient` | all (rows filtered by `can_access_patient`) | `New Project`, filters `All Clinics` / `All Doctors` / `All Labs`, `Archives` | for non-admins, a `user_assignments` row that resolves to projects | `/patient/$id` |
| `/patient/$id` | (row click) | anyone passing `can_access_patient` | all | `Add`, `Assign to`, `Create`, `Complete`, `Discard`, `Delete`, tabs `Details` / `Clinical` / `Aligners` / `Assets` / `Billing` / `Chat` / `Communication` | project access | stays |
| `/kanban` | Kanban Board | `admin`, `coordinator`, `customer_agent`, `sales` | all | `Accept`, `Reject`, `Start`, `Hold` | a case request in the matching state | stays |
| `/submitted-cases` | Submitted Cases | `admin`, `coordinator`, `customer_agent`, `sales` | all | `Accept`, `Reject`, open row | a submitted case request | `/case-submission/$id` |
| `/case-submission` · `/case-submission/$id` | (from Submitted Cases) | same as above | all | `Add Services`, `Submit`, `Convert` | request must not already be converted | `/patient/$id` of the created project |
| `/case/$patientId` | Case Graph | anyone with project access | all | node click | a project | node's screen |
| `/network` · `/network/browse` · `/network/$patientId` | Workspace Network | all except `patient` | all | node click, `Browse` | — | node's screen |
| `/graph` · `/graph/$patientId` | (not in nav) | all except `patient` | all | node click | — | node's screen |
| `/assets` | Global Assets | roles with `assets.view` | all | `Upload`, `Download`, filter `All Tags` | download requires the asset policy to permit it (`get_asset_access_policy`) | stays |

## SCHEDULE — module `clinical`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/appointments` | Appointments | `admin`, `coordinator`, `receptionist`, `dentist` | all | `New Appointment`, `Patient Check-In`, `Assign Doctor`, `Change`, `Reject`, views `Day` / `Month` / `List`, `Today` | New Appointment needs a project and a provider with availability; `Change`/`Reject` need a pending change request | stays |
| `/visit/$appointmentId` | (from calendar) | same | all | `Complete`, `Add note` | a confirmed appointment | `/patient/$id` |
| `/kiosk` (public) | (not in nav) | unauthenticated kiosk | — | `Check in` | a booked appointment today | stays |

## CLINICAL — module `clinical` (no sidebar entries by design; reached from a project, Catalogue or cmd-K)

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/clinical-notes` · `/clinical-notes/$patientId` | (deep link) | `admin`, `dentist`, `coordinator` | all | `Save note`, `Sign` | project access | stays |
| `/plan/$id` | (from project) | `admin`, `dentist`, `designer`, `coordinator` | all | `Edit`, `Diff`, `Publish`, `Create estimate` | Create estimate needs a plan option selected; a sent/approved estimate is never modified | `/billing/estimate/$estimateId` |
| `/procedures/$patientId` | (from project) | `admin`, `dentist` | all | `Complete`, `Bill procedures` | Bill procedures needs completed, unbilled procedures and appends only to a DRAFT invoice | `/billing/$invoiceId` |
| `/consent-forms` | (not in nav; Catalogue is canonical) | `admin` | `owner`, `admin` | `Generate`, `Send` | a consent template | stays |
| `/preset-forms` | (not in nav; Catalogue is canonical) | `admin` | `owner`, `admin` | `Save preset` | — | stays |
| `/work-order/$id` | (chip deep link) | `admin`, `production`, `coordinator` | all | `Advance stage` | job in a non-terminal stage | stays |

## OPERATIONS — modules `production`, `dispatch`, `assets`, `vendor`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/production` | Production Board | `admin`, `production`, `coordinator`, `designer` | all | `New job`, `Pipeline`, `Shipments`, filters `All Status` / `All Priority` | New job needs a project | `/production/job/$id` |
| `/production/new` | (from `New job`) | same | all | `Create job` | a project and a production stage set | `/production/$id` |
| `/production/$id` · `/production/job/$id` | (row click) | same | all | stage strip advance, `Complete` | current stage must be the active one | stays |
| `/production/pipeline` | Pipeline | same | all | column drag | — | stays |
| `/dispatch` | Dispatch | `admin`, `dispatch`, `coordinator` | all | `Create shipment`, `Mark dispatched`, `Mark delivered` | a completed job or lot to ship | stays |
| `/inventory` | Inventory | `admin`, `production`, `coordinator`, `accounts` | all | `Add item`, `Restock`, `Use`, `Transactions` | `Use` needs stock on hand | stays |
| `/analytics/vendors` | Vendor Performance | roles with `vendor-performance` | all | date range | at least one vendor order | stays |
| `/analytics` | (not in nav) | `admin`, `accounts` | `owner`, `admin` | range picker | — | stays |
| `/storefront` | Storefront | roles with `storefront` | all | `Add to order` | a published product | stays |

## FINANCE / BILLING (expandable "Billing" block) — module `invoicing`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/billing` | Invoices | roles with `invoicing.view` (`admin`, `accounts`, `coordinator`, `receptionist`, clinic/doctor for own) | all | `New invoice`, filters `All Status` / `All Clients`, `Awaiting reception` | — | `/billing/$invoiceId` |
| `/billing?awaiting=1` | Awaiting reception (n) | same | all | open row | at least one awaiting invoice | `/billing/$invoiceId` |
| `/billing/new` | (from `New invoice`) | same | all | `Save draft` | a project or client | `/billing/$invoiceId` |
| `/billing/$invoiceId` | (row click) | same | all | `Edit` (view-only by default), `Add line`, `Send`, `Record Payment`, `Issue credit note`, `Cancel`, `Print` | `Add line`/`Edit` need status `draft` and `is_locked = false`; `Record Payment` needs a balance due and is single-submit guarded plus DB-deduplicated; `Issue credit note` works on locked invoices | stays |
| `/billing/receipts` | Receipts | `admin`, `accounts`, `receptionist` | all | filters `All Methods`, open row | — | `/billing/$invoiceId` |
| `/billing/expenses` | Expenses | `admin`, `accounts` | all | `New Expense`, `Assign to Client`, `Billable to client` | — | stays |
| `/billing/estimates` | Estimates | roles with `estimates` | all | `Open invoice`, `Delete` | Delete only on a draft estimate | `/billing/estimate/$estimateId` |
| `/billing/estimate/new` · `/billing/estimate/$estimateId` | (from Estimates) | same | all | `Add`, `Add from catalog`, `Duplicate`, `Send`, `Convert to invoice` | a client; a sent/approved estimate cannot be edited | `/billing/$invoiceId` |
| `/finance` | Financial Ledger | `admin`, `accounts`, `coordinator` | all | tabs `Overview` / `Client Ledger` / `Expense Breakdown` / `Payment Aging` | — | stays |
| `/finance/ledger` | Contribution Ledger | `admin`, `accounts` | `owner`, `admin` | tabs `Claims` / `By party`, `Claim detail` | needs an active rate card — otherwise shows "No active rate cards yet" | stays |
| `/finance/rate-cards` | Rate Cards | `admin`, `accounts` | `owner`, `admin` | `New card`, `Effective from`, `Claim type`, `Save` | a party (clinic/doctor/lab/company) to attach terms to | stays |
| `/patient-ledger` (from a project) | (deep link) | project access | all | `Record Payment` | an outstanding invoice | stays |

## PEOPLE — modules `communications`, `crm`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/messages` | Messages | all with `communications.view` | all | `New Direct Message`, `Send` | a recipient | stays |
| `/crm` | CRM Hub | `admin`, `sales`, `customer_agent`, `coordinator` | all | `Chat`, `Ledger`, `Links`, `Assets`, `Billing`, `Save` | — | stays or linked record |

## ADMIN → Workspace

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/team` | Team | `admin` | `owner`, `admin` | `Add user`, `Change role`, `Deactivate` | creating a user needs an explicit valid global role; failure rolls the auth user back | stays |
| `/organisations` | Organisations | `admin` | `owner` (own org only) | `New organisation`, row link | `New organisation` needs a name and a kind (`Clinic`, `Lab`, `Clinic + Lab`); platform admin only | `/organisations/$id` |
| `/organisations/$id` | (row click) | `admin` | `owner` of that org | tabs `Profile` / `People` / `Access` / `Finance` / `Modules` / `Activity`; `Invite person`, `Finish`, `Cancel` | invite refuses to complete with zero effective project access; `owner`/`admin`/global-admin invites go to `awaiting_approval` unless the caller is a platform admin | stays |
| `/admin/assignments` | (retired) | `admin` | — | — | — | redirects to `/organisations` |
| `/admin/signup-requests` | Signup Requests | `admin` | `owner`, `admin` | `Approve`, `Request info`, `Reject` | a pending request | stays |
| `/admin/roles` | Roles & Permissions | `admin` | `owner`, `admin` | `Save`, `Add custom role` | — | stays |
| `/admin/permissions-matrix` | Permissions Matrix | `admin` | `owner`, `admin` | toggle cell, `Save` | admin short-circuits the matrix; role-less accounts are denied everywhere | stays |
| `/settings` | Settings | `admin`, module `settings` | `owner`, `admin` | tabs `Clinics` / `Doctors` / `Labs` / `Companies` / `CRM Contacts` / `Automation` / `Export Data`, `Save`, `Admin Handbook` | — | stays |

## ADMIN → Catalogue & Templates

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/catalog` | Catalogue (Bulk I/O) | `admin` | `owner`, `admin` | `Add`, `Edit`, `Import`, `Export`, tab `consent` | import needs a matching CSV header row | stays |
| `/notification-settings` | Notif. Templates | `admin` | `owner`, `admin` | `Save`, toggle `Email & in-app` | a template must map to an emitted event key to ever fire | stays |
| `/admin/visual-guides` | Visual Guides | `admin` | `owner`, `admin` | `Upload`, `Save` | — | stays |
| `/admin/automation` | (not in nav) | `admin` | `owner`, `admin` | `Enable rule` | a rule must listen for an emitted event | stays |

## ADMIN → Knowledge — module `knowledge`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/knowledge-base` | Knowledge Base | `admin` | `owner`, `admin` | `Add document`, `Re-index` | — | stays |
| `/agent/ingest` | Knowledge Engine | `admin` | `owner`, `admin` | `Ingest` | a source document | stays |

## ADMIN → Monitoring — module `audit` / `critical_transitions`

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/health` | System Health | `admin` | `owner`, `admin` | `Refresh`, `Backend & queue status` | — | stays |
| `/admin/data-quality` | Data Quality | `admin` | `owner`, `admin` | `Run checks`, reconciliation panel, unbilled register, unquoted register | — | linked record |
| `/admin/identity` | Identity Links | `admin` | `owner`, `admin` | `Resolve`, `Pick entity` | a row in the identity review queue | stays |
| `/admin/critical-transitions` | Critical Transitions | roles with `critical-transitions` | `owner`, `admin` | `Acknowledge` | an open alert | stays |
| `/audit-logs` | Activity Logs | `admin`, staff; module `audit` | all | filters, `Export` | — | stays |
| `/admin/ai-usage` | (not in nav) | `admin` | `owner`, `admin` | `Set cap` | — | stays |
| `/admin/share-audit` | (not in nav) | `admin` | `owner`, `admin` | `Revoke link` | an active share link | stays |

## ADMIN → Data

| Path | Nav label | Global roles | Org roles | Primary actions | Requires | Lands on |
|---|---|---|---|---|---|---|
| `/admin/exports` | Backup & Restore | `admin` | `owner`, `admin` | `Export Data`, `Bulk DB snapshot`, restore modes `Replace` / `Merge` / `Duplicate`, `Last export report` | restore requires a bundle whose `manifest.json` checksums verify | stays |
| `/archives` | Archives | `admin` | `owner`, `admin` | `Restore`, `Delete permanently` | an archived row | stays |
| `/admin/tools` | Tools Library | `admin` | `owner`, `admin` | `Add tool`, `Assign` | — | stays |

---

## Screens that exist but are NOT reachable from navigation

Reachable by URL, deep link, cmd-K or an in-page link only.

| Path | Why it is off-nav |
|---|---|
| `/command/classic` | superseded by `/command`; kept as a fallback |
| `/graph`, `/graph/$patientId` | superseded by `/network` |
| `/network/browse`, `/network/$patientId` | reached from `/network` |
| `/clinical-notes`, `/clinical-notes/$patientId` | reached from a project |
| `/consent-forms`, `/preset-forms` | Catalogue is the canonical CRUD surface |
| `/procedures/$patientId`, `/plan/$id`, `/visit/$appointmentId`, `/work-order/$id`, `/production/job/$id`, `/production/new`, `/case/$patientId` | per-record deep links |
| `/billing/new`, `/billing/$invoiceId`, `/billing/estimate/new`, `/billing/estimate/$estimateId` | reached from the Billing lists |
| `/analytics` | only `/analytics/vendors` is linked |
| `/admin/ai-usage`, `/admin/share-audit`, `/admin/automation` | admin utilities, no nav entry |
| `/search` | opened by the sidebar search box / cmd-K, not a nav row |
| `/home` | duplicate of `/`; legacy path |
| `/kanban/board` | `/kanban` is the linked entry |
| `/inbox/next`, `/inbox/all` | `/inbox` and `Inbox — All Users` cover these |
| `/client-dashboard`, `/doctor-dashboard`, `/user-dashboard` | legacy role landing pages; superseded by `/` + `/dashboard`. **Candidates for retirement.** |
| `/install`, `/admin-activate` | one-time bootstrap screens |
| `/settings` sub-pages, `/tools/$slug` | reached from their parent |
| Public token screens: `/b/$token`, `/book/$token`, `/p/$token`, `/phase/$token`, `/journey/$token`, `/report/$token`, `/estimate/$token`, `/snap/$token`, `/v/$id`, `/aligner-confirm`, `/email-unsubscribe`, `/unsubscribe`, `/kiosk` | unauthenticated by design; shared by link or email |
| `/auth`, `/reset-password` | pre-login |

## Nav items that lead somewhere incomplete

| Nav label | Path | State |
|---|---|---|
| Rate Cards | `/finance/rate-cards` | Screen and writes work, but `fee_schedules` is empty in live data, so Contribution Ledger shows "No active rate cards yet" until a card is created. |
| Contribution Ledger | `/finance/ledger` | Depends on the above; empty until a rate card and terms exist. |
| Case Graph | `/case/$patientId` | Only rendered in the sidebar when the caller can see at least one project; hidden (not broken) otherwise. |
| Storefront | `/storefront` | Visible only with the `storefront` capability; product catalogue is empty in live data. |
| (retired) Admin → Assignments | `/admin/assignments` | Redirects to `/organisations` → People. No dead end, but old bookmarks land on the redirect. |
