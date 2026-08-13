# B4 — Orphans, Dead Ends and Consistency

## (i) Data that can be created but never surfaces

- **Tasks.** 48 rows, all status `todo`. `get_my_inbox` only returns `pending`/`in_progress`, so none appear in the inbox. Visible only inside the individual project page.
- **Patient portal actions.** 3 rows written by portal RPCs; **no staff-facing read path** exists. A patient requesting something through the portal produces a row nobody ever sees.
- **Edit history.** 9 rows total; almost no screen renders field-level history, so "who changed this field" is effectively unavailable.

## (ii) UI that writes to tables nothing reads

- `preset_sections` — 18 rows, **zero references in current code** (left over from an earlier preset builder).
- `entity_links` — written by relational tooling, 0 rows, only `Inventory` reads it.
- `production_batches` — 0 rows, no read path.
- `shipments.expense_id` / `vendor_orders.expense_id` — writable columns with no producer and no consumer.

## (iii) Tables with rows but no read path

`preset_sections` (18), `patient_portal_actions` (3). Everything else with rows has at least one reader.

## (iv) Routes unreachable from navigation

`/finance`, `/analytics`, `/graph`, `/network/browse`, `/search`, `/kanban/board`, `/admin/ai-usage`, `/admin/automation`, `/admin/share-audit`, `/preset-forms`, `/consent-forms`, `/inbox/next`, `/production/pipeline`.
Also: `/kanban` in the sidebar renders **PatientLedger**, not the Kanban board — the board itself is only at `/kanban/board`, which nothing links to. And `/production/$id` and `/production/job/$id` are duplicate detail routes for the same component.

Dead page components with no route: `ClientDashboard`, `DoctorDashboard`, `UserDashboard`, `CommandCenter`, `PatientPortal`, `GlobalNetworkLegacy`, `GlobalNetworkRadial`.

Broken command mapping: `route-resolver.ts` key `production pipeline` → `m.production-pipeline`, an id that does not exist in the nav catalogue (resolves to `null`).

## (v) Events emitted with no reaction / reactions with no event

Emitted but **no reaction rule**: `case_request.submitted` (15), `clinical_finding.created` (19), `invoice.updated` (4), `user.role_assigned` (35).

Reaction rules listening for types **never emitted**: `appointment_rescheduled`, `estimate.created`, `estimate.sent`, `invoice.paid`, `job.stage_changed`, `new_remark`, `plan_finalized`, `plan.published`.

Only **5** reaction runs against 129 events — the dispatcher is effectively idle.

## (vi) Notification templates never triggered

52 templates exist; only 11 event types are ever emitted. Never-triggered templates include: `aligner_team_update`, `appointment_cancelled`, `appointment_created`, `appointment_requested`, `appointment.checked_in`, `appointment.completed`, `appointment.no_show`, `case_accepted`, `case_completed`, `case_converted`, `case_on_hold`, `case_rejected`, `consent_signed`, `critical_event`, `expense.recorded`, `finding_created`, `invoice_sent`, `invoice.deleted`, `low_stock_alert`, `mention`, `payment_received`, `plan_published`, `plan_unfinalized`, `procedure_started`, `procedure_completed`, `production.stage_changed`, `progress_photo_uploaded`, `shipment.delivered`, `stage_backward`, `treatment_plan.approved`, `treatment_plan.completed`.

**Duplicate templates for the same real event** (dot vs underscore naming): `appointment_cancelled` / `appointment.cancelled`; `appointment_rescheduled` / `appointment.rescheduled`; `case_converted` / `case_request.converted`; `finding_created` / `clinical_finding.created`; `invoice_sent` / `invoice.sent`; `plan_published` / `plan.published`. Whichever spelling the emitter does not use is dead weight, and a future emitter picking the wrong one silently sends nothing.

## (vii) Chip navigation that does not navigate

From `RelationalChip.ENTITY_ROUTES` and `RelationalPreviewDrawer`:

| Chip kind | Problem |
|---|---|
| `finding` | Targets `/clinical-notes?finding=<id>`; that route **ignores the param**, and the preview drawer has no branch for findings — no-op in both directions. |
| `remark` | Targets `/inbox/all?remark=<id>`; the param is never read — no-op. |
| `workorder` | Drawer's "Open" button navigates to `/case-submission/<id>` instead of `/work-order/<id>`. |
| `treatment_option` | No drawer render branch → empty preview panel. |
| `production_job` | Chip map says `/production/job/<id>`, drawer and `WorkOrderDetail` use `/production/<id>` — two truths. |
| `OwnerChips` | Looks like a chip but is purely presentational — clinic/doctor badges never open anything. |

Modules that display patient/doctor/company references but still use raw text instead of chips: **Ledger, Appointments, Dispatch, CRM (re-implements its own chip UI), Analytics, Consent forms, Clinical notes, Global assets, Production dashboard**.

## (viii) Permissions

`permissions` / `role_permissions` are seeded for all non-admin roles. No permission rows reference removed modules, but there are **no rows for the newer surfaces** (estimates, storefront, knowledge engine, inbox), so those are gated only by role hard-coding in the UI, not by the matrix.

## Consistency problems

**Naming.** The same `patients` row is a *patient* in clinical modules, a *project* in CRM and the sidebar, and a *case* in the chip vocabulary. The same `case_requests` row is a *case* in chips/DB, a *submitted case* in `/submitted-cases`, and a *work order* in `/work-order/$id`. IDs differ too: patients use `patient_id_label`, cases and jobs use `display_id`.

**Status vocabularies that disagree.**

| Concept | Values in use | Conflict |
|---|---|---|
| tasks | `todo`, `pending`, `in_progress`, `completed` | RPC expects `pending`/`in_progress`; writer produces `todo` |
| treatment_plans | `draft`, `published`, `completed` | analytics counts `approved`, which never occurs |
| invoices | `draft`, `sent`, `paid`, `partially_paid`, `overdue` | estimates reuse the same column with `approved`/`rejected`, so a status alone doesn't tell you which document type you're looking at |
| events | dot (`invoice.sent`) vs underscore (`invoice_sent`) | both spellings exist in templates |

**Money.** All monetary columns are `numeric(14,2)`, FX `numeric(14,6)`, and `round2`/`round6` are applied in the write paths — consistent. The one inconsistency is *scope*: app screens exclude estimates from revenue, the analytics RPC does not.

**Dates/timezone.** DD/MM/YYYY HH:mm is applied through shared helpers; appointment slot logic uses `get_effective_tz`. No drift found.