# B1 — Module Inventory (what is actually reachable today)

Method: every route file under `src/routes` was read, mapped to its page component and the tables that page (plus its services) touches, then checked against the sidebar / nav-catalogue for reachability. Row counts come from live read-only queries.

Status key: **complete** = has UI + read path + data; **partial** = works but a hop is missing; **stubbed** = route exists, redirects or renders a placeholder; **dead** = no data path or unreachable.

## Core clinical

| Module | Routes | Primary tables | Rows today | Status |
|---|---|---|---|---|
| Projects (patients) | `/dashboard`, `/patient/$id` | patients, phases, treatment_plans, assets, tasks | 22 patients | complete |
| Clinical notes / findings | `/clinical-notes`, `/clinical-notes/$patientId` | clinical_notes, clinical_findings, medical_history, dental_history | 1 note, 19 findings | partial (notes barely used; findings do not surface in the inbox) |
| Procedures | `/procedures/$patientId`, inline in visit | procedure_records | 6 | partial (`visit_id` never populated — 0 of 6) |
| Visits | `/visit/$appointmentId` | appointments (+ procedure_records, invoices) | `visits` table: **0 rows** | partial — the workspace reads/writes **appointments**, the `visits` table is dead |
| Treatment plans | `/plan/$id` | treatment_plans, plan_sections, presets | 20 plans, 124 sections | complete |
| Consents | `/consent-forms`, `/v/$id` | patient_consents, signed_consents, consent_templates | 1 / **0** | partial (two parallel consent tables; signed artefacts never produced yet) |
| Appointments | `/appointments`, `/kiosk`, `/b/$token`, `/book/$token` | appointments, booking_requests, appointment_change_requests | 7 / **0** / **0** | partial (public booking + change-request loop never exercised) |
| Aligners | widgets in hub, `/aligner-confirm` | aligner_treatments, aligner_lots, aligner_progress_photos | **0 / 0 / 0** | stubbed in practice (code complete, never used) |

## Commercial

| Module | Routes | Primary tables | Rows today | Status |
|---|---|---|---|---|
| Invoices | `/billing`, `/billing/new`, `/billing/$invoiceId` | invoices | 90 (85 standard + 5 estimate) | complete |
| Estimates | `/billing/estimates`, `/billing/estimate/*`, `/estimate/$token` | invoices where `type='estimate'` | 5 | complete |
| Receipts | `/billing/receipts` | receipts | 70 | complete |
| Expenses | `/billing/expenses` | expenses | 3 | complete |
| Ledger | `/kanban` (renders `PatientLedger`) | cross-module counts | — | partial (no chips; route name misleading) |
| Finance dashboard | `/finance` | invoices, expenses, patients | — | complete but **not in the sidebar** |
| Analytics | `/analytics` | `analytics_summary` RPC | — | partial (see B4: counts estimates as revenue, plan approvals always 0) |
| Storefront / catalog | `/storefront` | products, product_variants, product_categories | — | complete |

## Production & logistics

| Module | Routes | Primary tables | Rows today | Status |
|---|---|---|---|---|
| Case requests | `/submitted-cases`, `/case-submission/*`, `/work-order/$id` | case_requests, case_request_items | 26 | complete |
| Production jobs | `/production`, `/production/new`, `/production/$id`, `/production/job/$id` | production_jobs, production_stages | 17 / 78 | complete (two duplicate detail routes) |
| Device lots | inside production UI | device_lots, production_batches | **0 / 0** | stubbed in practice |
| Shipments / dispatch | `/dispatch` | shipments | **0** | stubbed in practice |
| Vendor orders | `/analytics/vendors` | vendor_orders | **0** | stubbed in practice |
| Inventory | `/inventory` | inventory_items, inventory_transactions | items yes, **0 transactions** | partial (consumption trigger never fired) |

## Capture, knowledge, comms

| Module | Routes | Primary tables | Rows today | Status |
|---|---|---|---|---|
| Assets | `/assets` | assets | 295 | complete |
| Quick capture | hub sheet, `/snap/$token` | quick_captures | **0** | stubbed in practice |
| Inbox | `/inbox` (+ `/inbox/all`, `/inbox/next`) | `get_my_inbox` RPC | — | **partial — tasks are invisible (see B4-1)** |
| Notifications | `/notifications`, `/notification-settings` | notifications, notification_templates | 282 / 52 | partial (template/event naming drift) |
| Messages | `/messages` | communications | 7 | complete |
| Knowledge engine | `/agent/ingest`, `/admin/knowledge-base` | kb_documents, kb_chunks, kb_lexicon | in use | complete |
| Tools library | `/tools`, `/tools/$slug`, `/admin/tools` | tools, tool_views | 1 view | complete |
| Journeys | `/journey/$token`, `/phase/$token` | journeys, journey_steps | **0 / 0** | dead in practice (inbox reads journey_steps that never exist) |
| Network / graph | `/network`, `/network/$patientId`, `/graph*`, `/case/$patientId` | patients + derived | — | partial (`/network/browse` renders `GraphIndex`, not a browse view) |

## Admin

`/team`, `/settings`, `/admin/catalog`, `/admin/roles`, `/admin/permissions-matrix`, `/admin/signup-requests`, `/admin/data-quality`, `/admin/exports`, `/admin/health`, `/admin/visual-guides`, `/admin/critical-transitions`, `/archives`, `/audit-logs` — all complete and reachable.

Reachable only by typing the URL (no navigation entry): `/finance`, `/analytics`, `/graph`, `/network/browse`, `/search`, `/kanban/board`, `/admin/ai-usage`, `/admin/automation`, `/admin/share-audit`, `/preset-forms`, `/consent-forms`, `/inbox/next`, `/production/pipeline`.

## Dead page components (exist in `src/pages`, no route imports them)

`ClientDashboard.tsx`, `DoctorDashboard.tsx`, `UserDashboard.tsx`, `CommandCenter.tsx`, `PatientPortal.tsx`, `GlobalNetworkLegacy.tsx`, `GlobalNetworkRadial.tsx`. The three role dashboards are still referenced by `RoleHome.tsx`, which is itself only reachable at `/home`; `/client-dashboard`, `/doctor-dashboard` and `/user-dashboard` are redirect stubs.

## Broken nav mapping

`src/lib/route-resolver.ts` maps the key `production pipeline` to catalogue id `m.production-pipeline`, which does not exist in `NAV_CATALOGUE` — the lookup silently returns `null`, so voice/command "production pipeline" goes nowhere.