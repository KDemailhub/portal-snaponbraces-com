
This revision folds in your inline annotations: lifecycle/case-pathway wiring, batch-aware production, kanban history retention, RBAC-scoped boards/invoices, and presets that drive every module's billing source.

---

## 1. Bottom-strip layout & FAB collision

- CSS var `--tabbar-h` (44px desktop, 40px mobile) set by `TabBar` on mount; cleared on unmount.
- `FloatingDock` bottom = `calc(var(--tabbar-h, 0px) + 12px)` desktop, `calc(56px + var(--tabbar-h, 0px) + 12px)` mobile.
- z-index: BottomNav 50 > TabBar 40 > FloatingDock 30 > content.
- `Layout` `<main>` adds `pb-[calc(var(--tabbar-h,0px)+env(safe-area-inset-bottom))]`.

Files: `TabBar.tsx`, `FloatingDock.tsx`, `Layout.tsx`, `index.css`.

---

## 2. Tab discipline — only secondary navigation creates tabs

- New helpers in `useOpenTabs.tsx`: `openInTab(route, title?)` and `navigateReplace(route)`.
- Remove the implicit `upsertTab` on every route change.
- Sidebar / BottomNav / breadcrumb → `navigateReplace`.
- Card / RelationalChip / "Open in new tab" menu / Cmd-click / middle-click → `openInTab`.
- Command palette default = replace; "↵+Shift" = open in tab.

Files: `Layout.tsx`, `useOpenTabs.tsx`, `Sidebar.tsx`, `BottomNav.tsx`, `RelationalChip.tsx`, `CommandPalette.tsx`, `WorkflowKanban.tsx`, list cards.

---

## 3. Patient Companion link — full self-service portal + PIN + revoke

- Table `patient_companion_access (id, patient_id, token, pin_hash, pin_hint, pin_kind enum dob|phone4|name|custom, expires_at, revoked_at, last_seen_at, created_by)`.
- Authenticated users with `clinical.share` permission see a **"Companion Access"** card on `PatientDetail` showing: token URL, pin_hint, last_seen, expires, **Reveal PIN**, **Regenerate PIN**, **Revoke**, **Extend expiry**.
- Public route `/companion/:token` → PIN gate → patient surface reusing `PatientPortal` blocks: aligner confirm/track, plan accept/decline, appointment request, journey timeline, message thread, photo upload.
- Edge fn `verify-companion-pin` issues a 12h signed cookie; rejects if `revoked_at` or expired.
- Every companion action writes `patient_notes (source='companion')` so it surfaces in ledger + Inbox.

Files: migration; `verify-companion-pin/index.ts`; `pages/PatientCompanion.tsx`; `components/CompanionAccessCard.tsx`; route in `App.tsx`.

---

## 4. Kanban — Move/Copy arrow + batch tracking + history retention

### 4a. Per-card transfer arrow
- Each card (Plan, Patient, Job, Invoice, Appointment, Design, Dispatch) gets a `▸` button → `KanbanTransferPopover` with **Move** (promote) and **Copy/Spawn** (sibling via `entity_links`).
- All transitions go through `lib/kanban-transfer.ts` → wraps `case-conversion`, `state-change`, `production`, `billing` services.

### 4b. Batch-aware production (the upper-20/lower-15 case)
- New table `production_batches (id, plan_id, patient_id, jaw enum upper|lower|both, planned_count, batch_no, produced_count, dispatched_count, status, created_at)`.
- `production_jobs` gains `batch_id` FK.
- "Plan accepted" → `case-conversion` creates one `production_batches` row per jaw with `planned_count`.
- Each printed/produced batch decrements remaining = `planned_count − sum(produced_count)`. When `remaining > 0` and aligner tracking shows patient on step `produced_count − N` (configurable nudge threshold), Inbox gets a "Start next batch" card with quick action to spawn the next `production_jobs` row pre-filled with `count = min(remaining, default_batch_size)`.
- Aligner tracking module already writes `aligner_progress`; we add a trigger that inserts a `journey_steps` row "next-batch-due" when threshold hit → drives Kanban hint chip on the design card.

### 4c. History retention across kanbans
- `entity_links` already records source→target. Each Kanban board reads its module's cards **plus** ancestors via `entity_links` in a collapsible "Previous cycles" footer per card. Card click opens a timeline drawer showing every state hop across modules with timestamps.
- New view `v_card_history (entity_kind, entity_id, hops jsonb)` powers the drawer in one query.

### 4d. Findings → Plan → Procedure → Invoice chain
- Same pattern: each transition writes `entity_links` of kind `derived_from`. Invoice draft on a procedure shows "Source: plan #x · finding #y" chip. Closing/voiding upstream surfaces a warning on downstream cards.

Files: migrations (`production_batches`, `entity_links` index); `kanban-transfer.ts`; `KanbanTransferPopover.tsx`; `WorkflowKanban.tsx`; `GlobalKanban.tsx`; `CardHistoryDrawer.tsx`.

---

## 5. Per-user fine-grained permissions

- Table `user_permission_overrides (user_id, module, action, resource nullable, allow boolean, granted_by, expires_at)`.
- Server fn `has_permission(_user, _module, _action, _resource)` already exists per `permission-resources.ts`; extend to merge overrides (deny > allow > role default).
- `usePermissions` hook merges in client too for visibility.
- `CreateUserDialog` and `TeamManagement` profile drawer get a **Permissions** tab with grouped matrix: each row shows `role default chip` + Add/Remove. Row deltas saved to overrides.
- `Sidebar`, `BottomNav`, `CommandPalette`, every Kanban board filter their visible items via the merged matrix → no clutter.
- Audit row written on every override change.

Files: migration; `usePermissions.tsx`; `PermissionMatrixDialog.tsx`; `CreateUserDialog.tsx`; `TeamManagement.tsx`; `Sidebar.tsx`; `BottomNav.tsx`; `nav-catalogue.ts`.

---

## 6. Unified Preset Catalog (the single billing source)

### Table
`preset_catalog (id, kind, code, label, description, default_amount, currency, unit, applicable_modules text[], mappings jsonb, parent_id nullable, active, company_id, created_by, created_at)`.

`kind` enum:
`service, treatment, procedure, fee, plan_template, item, expense, discount, tax, email_template, icd10, finding, material, consent_template, request_type, tag`.

### Treatments / procedures vs services / items — how billing flows
| Kind | Where authored | Where consumed | Billing source |
|---|---|---|---|
| `treatment` | Plan templates | `TreatmentPlanOptionsPanel` (composes procedures) | sums child procedure fees |
| `procedure` | Clinical | `ProcedureExecutionInline`, plan rows | own `default_amount` (clinical fee) |
| `service` | Lab side | `production_jobs` line | own `default_amount` (lab fee) |
| `item` | Inventory | Invoice line picker | own `default_amount` |
| `expense` | Expenses page | Expense entry | own `default_amount` |
| `fee` | Generic ad-hoc | Manual invoice add | own `default_amount` |
| `discount` / `tax` | Invoice footer | Invoice totals | percentage or fixed |

`mappings` example for a procedure:
```json
{ "icd10": ["K02.1"], "consent_template_id": "uuid", "default_consent_required": true,
  "lab_service_id": "uuid",        // if procedure also spawns a lab job
  "auto_invoice_on": "completed"   // or "accepted" | "manual"
}
```

### Why one table works for many billing sources
Each invoice line stores `preset_id` + `kind` + frozen `amount`. So clinical billing pulls procedures, lab billing pulls services, expenses pull `expense` — all from the same catalog, filtered by `applicable_modules`. The `parent_id` lets a `treatment` template own its child procedures without duplication.

### Migration
- Move existing `tag_presets`, `expense_items`, `request_types` rows in. Old tables become VIEWs over `preset_catalog` for back-compat for one release.
- Seed: 100+ ICD-10 dental codes, 50+ CDT procedure codes with default fees (editable), common consent templates, common ortho/perio/endo/prostho service kinds.

### Wiring
- `PresetForms.tsx` → tabs per kind, applicable-modules multi-select, parent picker for `treatment → procedure`.
- `TreatmentPlanOptionsPanel` row picker filtered to `kind in (treatment, procedure)` + `applicable_modules @> {clinical}`.
- `ClinicalProposalDialog` autofill: AI returns code → catalog lookup → fee + ICD + consent prompt.
- Plan accept → `case-conversion`: for each row with `lab_service_id`, spawn `production_jobs`; for each row with `auto_invoice_on='accepted'`, create draft invoice line.
- Procedure `completed` → if `auto_invoice_on='completed'`, append to draft invoice (or create one).
- Billing add-line dropdown → catalog filtered to `kind in (service, procedure, fee, item)`.
- Consent template picker, appointment reason picker, expense picker, email template picker — all read from `preset_catalog`.

Files: migration; `lib/preset-catalog.ts`; updates to `PresetForms`, `ClinicalProposalDialog`, `TreatmentPlanOptionsPanel`, `case-conversion`, `Billing`, `ConsentForms`, `AppointmentCalendar`, `ExpensesList`.

---

## 7. Global Voice-to-Notes (any module, any speciality)

- `FloatingDock` mic → `GlobalVoiceCapture` sheet.
- Records → `transcribe-audio` → `extract-clinical-from-voice` with `mode='auto'`, `route`, `patient_id` (if any), `module`.
- Routing:
  - On patient page → `ClinicalProposalDialog`.
  - Off patient → "Where should this go?" picker (Patient search / Quick capture inbox / New plan / New appointment / New expense).
- Speciality blocks added to extractor prompt: ortho (IPR, attachments, brackets), perio (pocket depths, BOP, mobility), endo (canals, working length, obturation), prostho (abutments, shade, occlusion), pedo (eruption, fluoride, sealants), oral surgery (extraction, suture, biopsy).
- Long unstructured dictations → fallback to `quick_captures` raw transcript.

Files: `GlobalVoiceCapture.tsx`, `FloatingDock.tsx`, `extract-clinical-from-voice/index.ts`, `useQuickCaptures.ts`.

---

## 8. Calendar share — request-an-appointment

- Tables `availability_share` and `appointment_requests`.
- `AppointmentCalendar` → "Share availability" dialog: label, slot length, working hours, services (preset codes), expiry. Lists active shares + revoke.
- `/book/:token` page: shows next 14 days of free slots (owner's appointments minus working hours), realtime subscription removes booked slots live.
- Visitor picks slot, fills name/phone/reason → `appointment_requests` row.
- Owner Inbox card "New request" → **Approve to existing patient** (search/select) or **Create patient** → on approve:
  - `crm-resolve` finds by phone, otherwise inserts patient.
  - Inserts `appointments`, sets doctor=owner.
  - Writes `entity_links (request → appointment → patient)` so chips + journey + relational nav reflect lineage.
  - Sends confirmation email.
- Spam: IP rate-limit + phone OTP via `send-consent-otp` for repeat requests.

Files: migrations; `public-availability/index.ts`; `pages/PublicBooking.tsx`; `components/calendar/ShareAvailabilityDialog.tsx`.

---

## 9. Lifecycle & Case Pathway — make them do something

### Lifecycle (PatientDetail "Lifecycle" panel)
- Today empty. Wire it to `journey_steps` + `entity_links` for that `patient_id`.
- Render as vertical timeline: Patient created → First visit → First plan → Plan accepted → Production batches → Dispatch → Appointments → Invoices → Payments → Aligner steps. Each node clickable → opens the source record (relational nav).
- Pulls from one RPC `get_patient_lifecycle(_patient_id)` returning ordered events with `kind, ref_id, ts, summary, status`.

### Case Pathway (Procedure Execution screen)
- Today static. Make it interactive:
  - Each stage chip is a button → opens that stage's detail drawer (finding / plan row / procedure record / invoice line / lab job).
  - Hover/tap shows full popup (not the basic chip): tooth involved, ICD code, fee, consent state, lab job status if any, last update.
  - Chevron between stages = transfer/copy action (same as Kanban arrow).
  - Strip subscribes to realtime so a lab job moving forward updates the chip live.
- Backed by same `entity_links`-based history view from §4c.

Files: `components/LifecycleTimeline.tsx`, `pages/ProcedureExecution.tsx`, `components/clinical/CasePathwayStrip.tsx`, RPC migration.

---

## 10. Invoices Kanban + RBAC-scoped boards

- New tab in `GlobalKanban`: **Invoices** lanes (draft → sent → partial → paid → overdue → void). Live search header (folder-style facets like other kanbans).
- Every Kanban board filters its lanes/cards via `usePermissions` + `useUserScope` (doctor / lab / accounts) so each user sees only what their merged permission matrix allows.
- "Overdue" computed via DB view (no nightly job needed).

Files: `GlobalKanban.tsx`, `WorkflowKanban.tsx`, view migration.

---

## 11. Cross-cutting hardening

- All state changes in §3/§4/§7/§8/§9 go through `lib/state-change.ts` → single ledger source.
- RLS for every new table via `can_access_patient` / company scoping.
- Realtime publication adds: `preset_catalog`, `appointment_requests`, `availability_share`, `user_permission_overrides`, `patient_companion_access`, `production_batches`.
- QA viewports: 1280, 768, 390.

---

## Execution order

```
Phase A  Layout + tab discipline                                       §1, §2  ✅
Phase B  Preset catalog migration + wiring                             §6      ✅ (extended `presets` table; CDT + ICD-10 seeded; UI tabs added)
Phase C  Per-user permissions overrides + RBAC-scoped boards           §5, §10 ✅ (Sidebar gated via usePermissions.can; matrix dialog already in TeamManagement)
Phase D  Kanban transfer + batch tracking + card history               §4      ✅ (transfer popover + v_card_history view + production_batches table; batch UI deferred to E)
Phase E  Lifecycle + Case Pathway interactivity                        §9
Phase F  Global voice                                                  §7
Phase G  Patient Companion + revoke                                    §3
Phase H  Calendar share & public booking                               §8
Phase I  Realtime + RLS + audit pass                                   §11
```

Each phase ships independently; B underpins D/E/G/H.

---

## Decisions captured

1. **Companion PIN**: practice user can view/regenerate/revoke from PatientDetail. Default kind = `phone4` (last 4 of phone), overridable.
2. **Preset migration**: old tables retained as VIEWs for one release; Admin → Archives shows raw legacy rows.
3. **Kanban → Financial**: copy creates **draft** invoice only; never auto-send.
4. **History across kanbans**: completed cycles remain visible as a "Previous cycles" collapsible on each card + dedicated history drawer.
5. **Booking spam**: IP rate-limit + phone OTP for repeat requests.

Reply **"go"** to start Phase A, or tell me to reorder/skip.
