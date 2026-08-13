# B2 — Integration Matrix (producer → consumer)

"Verified" = the mechanism was read in code and/or its effect confirmed against live data. "Unproven" = the wiring exists in code but no live row has ever travelled it in this workspace.

| Producer | Consumer | Mechanism | Verified | Gap |
|---|---|---|---|---|
| CRM entities | Projects | `settings_entities` + `patients.clinic_name/doctor_name` (denormalised strings, no FK) | Working | Renaming a clinic in CRM does not update existing projects; CRM re-implements its own chips instead of `RelationalChip` |
| Projects | Appointments | `appointments.patient_id` (no FK constraint) | Working | — |
| Appointments | Visits | `/visit/$appointmentId` reads appointments | Working | The `visits` table is never written; `procedure_records.visit_id` is null in 6/6 rows, so there is no durable "visit" record |
| Visits | Clinical notes / findings / procedures | direct inserts from `VisitWorkspace` | Working | Findings/procedures are not linked back to the visit (see above) |
| Clinical findings | Treatment plans | `treatment_plan_options`, manual selection in plan editor | Working | Manual bridge: clinician re-picks findings when building the plan |
| Presets | Plans / invoices | `presets` + `plan_sections.preset_id` | Working | `preset_sections` holds 18 rows with **no read path in current code** |
| Plans | Estimates | manual: user starts an estimate and picks catalog/preset items | Partial | **Manual bridge** — plan line items are not carried into an estimate |
| Estimates | Invoices | `estimate-decide` server fn mints `invoices` row on approval, `parent_invoice_id` link | Verified (1 approved estimate) | — |
| Invoices | Receipts | `receipts.invoice_id` FK + `record_payment` RPC | Verified (70 receipts) | — |
| Invoices | Ledger / Finance | `PatientLedger`, `FinancialDashboard` (`EXCLUDE_ESTIMATES` filter) | Verified | `analytics_summary` RPC has **no** estimate filter → `/analytics` revenue is inflated by estimate rows |
| Expenses | Finance | `expenses` read by dashboards | Working | Expenses are never auto-created from shipments/vendor orders (column exists, unused) |
| Plans | Case requests | manual conversion in plan/kanban | Working | Manual bridge by design |
| Case requests | Production jobs | `convert_case_advisory_lock` + `case_request.converted` event; 13 conversions recorded | Verified | — |
| Production jobs | Stages | `production_stages.job_id`, 78 rows | Verified | — |
| Production jobs | Device lots | `device_lots.job_id`, `approve_device_lot_production` RPC | **Unproven** (0 lots) | Whole lot layer unused; UI exists |
| Device lots | Shipments / Dispatch | `shipments.job_ids`, `handover_lot`, `acknowledge_lot_receipt` | **Unproven** (0 shipments) | Dispatch board has never had a row |
| Shipments | Expenses / Vendor orders | `shipments.expense_id`, `vendor_orders.expense_id` | **Unproven** (0 rows) | Freight/vendor cost never reaches the ledger automatically |
| Job completion | Inventory | `auto_consume_inventory_on_job_completion` trigger → `inventory_transactions` | **Unproven** (0 transactions, no job has reached `completed`) | Cannot confirm BOM consumption works |
| Procedures | Inventory | `auto_deduct_inventory_on_procedure` trigger | **Unproven** (0 transactions despite 6 procedures) | Either the procedures had no mapped materials, or the trigger path is inert — needs a live test |
| Job completion | Invoices | `auto_create_invoice_on_job_completion` trigger | **Unproven** | same reason |
| Aligner treatments | Lots / photos / appointments | `plan_aligner_lots`, `adjust_aligner_schedule`, confirm-token link | **Unproven** (0 rows in all three tables) | Entire aligner chain unexercised |
| Quick capture | Inbox / Assets | `quick_captures` → tag → `assets` | **Unproven** (0 captures) | Cannot confirm tagging round-trip |
| Assets | Records / share links | `assets.case_id`, `asset_links`, signed-URL resolvers | Verified (295 assets) | — |
| Consents | Clinical / Portal | `patient_consents` (charting) vs `signed_consents` (OTP artefact) | Partial | Two tables for one concept; `signed_consents` empty, `EntityRail` reads only that one so consents never show in the rail |
| Knowledge / lexicon | Voice capture → clinical extraction | `kb_lexicon` + repair pass in `transcribe-audio.server.ts` | Working | — |
| Clinical extraction | Tasks | `ensure_auto_task` RPC | Working (48 tasks) | Tasks are created with status `todo` and no assignee → **invisible in the inbox** (B4-1) |
| Tasks | Inbox / Project page | `get_my_inbox` RPC, `PatientDetail` task list | Broken for inbox | RPC filters `status in ('pending','in_progress')`; all 48 rows are `todo` |
| Any mutation | domain_events | `emit_event` + table triggers | Working (129 events, 11 types) | Only 11 of ~40 declared event types are ever emitted |
| domain_events | event_reactions → notifications | dispatcher route `/api/public/tasks/event-dispatcher` | Partial | 129 events but only **5 reaction runs**; 4 emitted types have no reaction rule, 8 reaction rules listen for types never emitted |
| notifications | Email queue → delivery | `EMAIL_TEMPLATE_MAP` + pgmq + `/lovable/email/queue/process` | Partial | 78 send-log rows, none recent; sender domain still unverified in this workspace |
| Share links | Plans / Phases / Journeys / Estimates / Booking / Companion | token columns + `share_link_views` | Verified (219 views logged) | Journey/phase links point at `journeys` (0 rows) |
| Kanban | Production / Projects | `GlobalKanban` reads case_requests + patients | Working | Lives at `/kanban/board` while `/kanban` shows the ledger — the sidebar link lands on the wrong screen |
| Every mutation | audit_logs / edit_history | `log_state_change` RPC + triggers | Partial | 184 audit rows but only 9 `edit_history` rows — field-level history is used by very few screens |
| All registers | Analytics | `analytics_summary` RPC | Partial | Ignores appointments, production stages, inventory, shipments; plan approvals hard-coded to a status value that does not exist |
| Tools library | Embedded apps | `tools` + `tool_views` | Working | — |
| Network graph | All entities | derived queries in `WorkspaceForceGraph` | Working | Empty chains (lots, shipments, aligners) render as isolated nodes |