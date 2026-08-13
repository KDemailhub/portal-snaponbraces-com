# B3 — Golden Journey Traces

Each hop is marked **auto** (data flows by itself), **manual** (a human re-keys or re-picks data), or **broken/unproven**.

## J1 — Enquiry → CRM → project → appointment → visit → clinical → plan → estimate → invoice → payment → receipt → ledger → analytics

| Hop | State | What the user actually experiences |
|---|---|---|
| Enquiry → CRM entity | manual | Someone types the clinic/doctor into CRM. Fine. |
| CRM → project created | manual | Clinic and doctor names are **copied as text** onto the project. Later renames in CRM don't follow. |
| Project → appointment | auto | Booking from the project pre-fills the patient. |
| Appointment → visit opened | auto | `/visit/<appointment>` opens the workspace. |
| Visit → notes/findings/procedures | auto write, **broken link** | Everything saves against the project but **not against the visit** — `procedure_records.visit_id` is null in all 6 rows and the `visits` table has 0 rows. Reopening the visit later cannot show "what happened in this visit"; the clinician scrolls the project timeline instead. |
| Findings → treatment plan | **manual** | The clinician re-selects the same findings/procedures in the plan editor. Nothing is carried over. |
| Plan → estimate | **manual** | The estimate is built from scratch out of the catalog. Plan line items are not offered. This is the single biggest re-keying point in the app. |
| Estimate → shared link → approval | auto | Client toggles items, approves. Works. |
| Approval → invoice | auto | Invoice minted with only accepted items (verified on the one approved estimate). |
| Invoice → payment → receipt | auto | Record-payment RPC writes the receipt and balance atomically. |
| Receipt → ledger | auto | Ledger and Finance both exclude estimates correctly. |
| Ledger → analytics | **wrong numbers** | `/analytics` revenue includes estimate rows (sent/approved/rejected) because the RPC has no type filter, and "plan approvals" always reads 0 because it counts status `approved` while plans use `published`/`completed`. |

## J2 — Plan approved → case request → job → stages → lot → shipment → dispatch → delivery → inventory → expense → vendor order → reconciliation

| Hop | State | Experience |
|---|---|---|
| Plan → case request | manual (by design) | Convert action in plan/kanban. |
| Case request → production job | auto | 13 real conversions recorded, advisory-locked, event emitted. |
| Job → stages | auto | 78 stage rows exist. |
| Job → device lot | **unproven** | 0 lots ever created. The approve-for-production path has never run in this workspace. |
| Lot → shipment → dispatch | **unproven** | 0 shipments. The dispatch board has never displayed a row. |
| Delivery acknowledged | unproven | Same chain. |
| Job completed → inventory consumed | **unproven** | No job has reached `completed`; `inventory_transactions` is empty, so the consumption trigger has never fired. |
| Job completed → invoice | unproven | Same trigger family. |
| Shipment → expense | **manual/dead** | `shipments.expense_id` exists but nothing writes it. Freight cost must be entered as a separate expense by hand. |
| Outsourced → vendor order → reconciliation | **unproven** | 0 vendor orders; `/analytics/vendors` shows an empty board. |

Net: J2 is verified only as far as **stages**. Everything downstream is code without a single live transaction.

## J3 — Aligner treatment → lots → patient confirms → progress photo → schedule adjust → next appointment → overdue alerts

Every table in this journey is empty (`aligner_treatments`, `aligner_lots`, `aligner_progress_photos` = 0). The UI, RPCs (`plan_aligner_lots`, `adjust_aligner_schedule`, `adjust_aligner_due_date`), token confirm page and overdue-inbox source all exist and read correctly, but **no hop has ever executed**. Cannot be called working until one treatment is run end to end.

## J4 — Voice capture → transcription → lexicon correction → extraction → findings/SOAP/procedures → auto-tasks → notes → billing

| Hop | State | Experience |
|---|---|---|
| Capture → transcript | auto | Works. |
| Transcript → lexicon repair | auto | Domain lexicon repair pass is wired. |
| Extraction → findings | auto | 19 findings exist. |
| Extraction → SOAP note | partial | Only 1 `clinical_notes` row in the whole database — the note path is effectively unused. |
| Extraction → procedures | partial | 6 procedure rows, none linked to a visit. |
| Auto-tasks | **broken end** | `ensure_auto_task` creates the task with status `todo` and no assignee. The inbox RPC only surfaces `pending`/`in_progress`, so **all 48 tasks are invisible in the inbox**. The user is told a follow-up task was created and then never sees it unless they open that specific project. |
| Procedures → billing | manual | Procedures do not auto-append to an invoice; the biller re-enters them. |

## J5 — Quick capture (offline) → inbox → tag → attach → asset library → dedup → right record

`quick_captures` has **0 rows**. Offline queue, burst camera, inbox "Unlinked" filter and tagging UI all exist; the chain has never carried a real capture. Assets themselves (295 rows) reach records fine when uploaded through the normal asset paths.

## J6 — Signup request → approval → user + profile + role + assignment → welcome email → first login → role home → permitted modules

1 signup request exists; 35 `user.role_assigned` events are recorded, so role granting works. Creation is atomic in `handleCreateUser` (auth user → role → profile → assignments → welcome email + notifications, with the email wrapped in a best-effort try/catch). Two gaps: the welcome **email** depends on the queue/sender domain that is not yet verified in this workspace, so in practice the new user gets the in-app notification only; and `/home` role routing still targets three page components that no route imports, so any future removal of `RoleHome` silently orphans them.

## J7 — Share-link lifecycle

Create → PIN/expiry → view → media renders → view logged → revoke: **verified**, 219 rows in `share_link_views`, PIN lockout and signed media resolution in place, `/admin/share-audit` reads the log (though that page is not linked from any menu). Gap: journey/phase share links resolve against `journeys`/`journey_steps`, both empty — a recipient of a journey link sees an empty timeline.

## J8 — Event → domain_events → event_reactions → notification → bell → email → delivery → unsubscribe

| Hop | State | Experience |
|---|---|---|
| Mutation → domain_events | auto | 129 events, 11 distinct types. |
| domain_events → reactions | **mostly not running** | Only **5** `event_reaction_runs` against 129 events. Four emitted types (`case_request.submitted`, `clinical_finding.created`, `invoice.updated`, `user.role_assigned`) have no reaction rule at all; eight rules listen for types that are never emitted. |
| → notification row → bell | auto where a rule exists | 282 notifications exist (most written directly by app code, not by reactions). |
| notification → email queue → delivery | partial | 78 send-log rows historically, nothing recent; sender domain unverified in this workspace, so "notification sent" means in-app only. |
| unsubscribe / suppression | auto | Routes and suppression tables are wired. |

## Manual bridges to close, in priority order

1. Plan → estimate line items (highest re-keying cost).
2. Findings → plan option selection.
3. Procedures → invoice lines.
4. Shipment/vendor cost → expense.
5. Visit identity (`visits` row) so a visit is a durable record rather than an appointment view.