
# Revised plan — close gaps, then ship F→I

This rolls your latest findings into the existing plan and fixes things that were marked done but aren't behaving correctly.

---

## Phase E.2 — Corrective sweep (do first, before F)

These are bugs / regressions that block the rest from feeling production-ready.

### E.2.1 Tab strip & FAB collision (re-do §1/§2 properly)
What's wrong now: sidebar clicks still spawn tabs; FloatingDock still overlaps the tab strip; "close all" missing.

Fix:
- `TabBar` writes `--tabbar-h` on mount, clears on unmount. Verified via `getComputedStyle(document.documentElement)`.
- `FloatingDock` bottom = `calc(var(--tabbar-h,0px) + 12px)` desktop / `calc(56px + var(--tabbar-h,0px) + 12px)` mobile. z-index: BottomNav 50 > TabBar 40 > Dock 30.
- Layout placement:
  - **Desktop**: TabBar pinned to bottom of viewport (above FAB), horizontally scrollable with shadow gradients on overflow.
  - **Mobile**: TabBar sits **above** BottomNav, scrolls horizontally.
- Tab discipline (real this time):
  - Remove the `useEffect` in `Layout` that calls `upsertTab` on every route change.
  - New `useOpenTabs` helpers: `openInTab(route, title)`, `navigateReplace(route)`.
  - Sidebar / BottomNav / breadcrumb / NavLink → `navigateReplace` (no tab).
  - Card / RelationalChip / "Open in tab" menu / Cmd-click / middle-click → `openInTab`.
- Tab popover (the `▾` arrow): list all open tabs + a **Close all** button + per-row close.

Files: `TabBar.tsx`, `FloatingDock.tsx`, `Layout.tsx`, `BottomNav.tsx`, `useOpenTabs.tsx`, `Sidebar.tsx`, `RelationalChip.tsx`, `CommandPalette.tsx`, `index.css`.

### E.2.2 Clinical proposal — actually mark findings & wire execution
What's wrong: voice → proposal accepts plans but doesn't insert into `clinical_findings`; ProcedureExecution has its own duplicate recorder.

Fix:
- `apply-clinical-proposal.ts`: when proposal contains `findings[]`, insert into `clinical_findings` (with `tooth_fdi`, `severity`, `icd10_code` mapped from preset_catalog), link them to the new plan via `entity_links (finding → plan)`.
- Remove the duplicate recorder in `ProcedureExecution`; reuse `VoiceClinicalCapture` already used on findings/plans, scoped to `mode='execution'`. The same proposal sheet handles all three contexts (findings / plans / execution) via a `target` param so user dictates once and routes correctly.
- Execution proposals → write `procedure_executions` rows + advance `journey_steps`.

Files: `lib/apply-clinical-proposal.ts`, `pages/ProcedureExecution.tsx`, `components/VoiceClinicalCapture.tsx`, `extract-clinical-from-voice/index.ts` (add `target` field to output schema).

### E.2.3 SOAP notes — keep or fold?
Decision: **fold**. Medical/dental history covers S; findings covers O; plans covers A; execution covers P. Replace the SOAP page with a read-only **"SOAP view"** that composes those four sources for any encounter. No new data captured there — purely a printable/exportable projection.

Files: `pages/ClinicalNotes.tsx` becomes a projection view; remove SOAPNoteEditor write paths (keep component for legacy view-only).

### E.2.4 Case Pathway — make interactive (Phase E remainder)
What's pending from Phase E:
- Each pathway chip = button → opens that stage's detail drawer (finding / plan row / procedure / lab job / invoice line).
- Hover/tap popup shows tooth, ICD, fee, consent state, lab job status, last update — pulled from `entity_links` ancestry (not the basic chip).
- Chevron between stages = same `KanbanTransferPopover` (move/copy/history).
- Realtime subscription so lab/job movement updates the strip live.

Files: `components/clinical/CasePathwayStrip.tsx`, `components/clinical/StageDetailDrawer.tsx` (new).

### E.2.5 Confirm Phase D for all modules (intra + inter)
Audit checklist before moving on:
- [ ] Plans Kanban card has `▸` (added in D.5 — verify renders).
- [ ] Patients Kanban card has `▸`.
- [ ] Aligner Kanban card has `▸`.
- [ ] Production jobs has `▸` (WorkflowKanban — done).
- [ ] Findings has `▸` (WorkflowKanban — done).
- [ ] Invoices Kanban (still pending board itself — added in §10) gets `▸`.
- [ ] Appointments Kanban gets `▸`.
- [ ] Each board's transfer targets are real downstream modules (not just sibling lanes). Targets registered in `kanban-transfer.ts` per `EntityKind`:
  - finding → plan, procedure
  - plan → production_job (design), invoice (draft), procedure
  - production_job (design) → production_job (production batch), dispatch
  - production_job (production) → dispatch, invoice
  - dispatch → invoice (lab), patient_note
  - appointment → procedure, plan
  - invoice → receipt
- [ ] Card history drawer opens from `▸` and shows full ancestry (verified for findings/jobs; verify for plans/aligners/invoices).
- [ ] "Previous cycles" collapsible footer on each card showing closed upstream entities (read-only chips).

Risks called out: orphan target (no doctor in receiving module) → drops into `Unassigned` lane + Inbox card. Idempotency: `entity_links (source_kind+source_id+target_kind)` unique to prevent double-spawn.

Files: `kanban-transfer.ts` (target registry), `GlobalKanban.tsx` (Invoices + Appointments boards), `WorkflowKanban.tsx`, `CardHistoryDrawer.tsx`.

---

## Phase F — Global Voice-to-Notes

(unchanged from earlier §7, plus E.2.2 makes it route into findings/plans/execution correctly)

- `FloatingDock` mic → `GlobalVoiceCapture` sheet.
- `transcribe-audio` → `extract-clinical-from-voice` with `mode='auto'`, `route`, `patient_id`, `module`, `target`.
- Routing:
  - On a patient page → existing proposal sheet, pre-selecting findings/plans/execution based on current section.
  - Off-patient → "Where to?" picker (patient search / quick capture / new plan / new appointment / new expense).
- Speciality prompt blocks: ortho, perio, endo, prostho, pedo, oral surgery.
- Long unstructured → `quick_captures` raw fallback.

Files: `GlobalVoiceCapture.tsx`, `FloatingDock.tsx`, `extract-clinical-from-voice/index.ts`, `useQuickCaptures.ts`.

---

## Phase G — Patient Companion (full self-service + PIN + revoke)

- Table `patient_companion_access (id, patient_id, token, pin_hash, pin_hint, pin_kind enum dob|phone4|name|custom, expires_at, revoked_at, last_seen_at, created_by)`.
- `CompanionAccessCard` on PatientDetail: token URL, pin_hint, last_seen, expires, **Reveal PIN**, **Regenerate**, **Revoke**, **Extend**.
- Public `/companion/:token`: PIN gate (edge fn `verify-companion-pin`, 12h signed cookie) → reuses PatientPortal blocks: aligner confirm/track, plan accept/decline, appointment request, journey timeline, message thread, photo upload.
- Every companion action writes `patient_notes(source='companion')` → ledger + Inbox.

Files: migration; `verify-companion-pin/index.ts`; `pages/PatientCompanion.tsx`; `components/CompanionAccessCard.tsx`; route in `App.tsx`.

---

## Phase H — Calendar share & public booking

- Tables `availability_share`, `appointment_requests`.
- `AppointmentCalendar` "Share availability" dialog (label, slot length, working hours, services, expiry) + active list with revoke.
- `/book/:token` shows next 14 days of free slots; realtime channel removes slots as they get booked.
- Visitor → `appointment_requests` row → owner Inbox card → Approve to existing patient (CRM resolve by phone) or Create new → inserts `appointments`, doctor=owner, writes `entity_links (request → appointment → patient)`, sends confirmation email.
- Spam: IP rate-limit + phone OTP via `send-consent-otp`.

Files: migration; `public-availability/index.ts`; `pages/PublicBooking.tsx`; `components/calendar/ShareAvailabilityDialog.tsx`.

---

## Phase I — Cross-cutting hardening

- Every state change goes through `lib/state-change.ts` (single ledger).
- RLS on all new tables via `can_access_patient` / company scoping.
- Realtime publication adds: `preset_catalog`, `appointment_requests`, `availability_share`, `user_permission_overrides`, `patient_companion_access`, `production_batches`.
- QA pass at viewports 1280 / 768 / 390 — TabBar/FAB/BottomNav stack verified.
- Permissions audit: every nav entry, kanban board, FAB action filtered by merged matrix from §5.

---

## Execution order (revised)

```
E.2  Corrective sweep (tabs+FAB, voice→findings, SOAP fold, Pathway, D-audit)   ← next
F    Global voice
G    Patient Companion + revoke
H    Calendar share & public booking
I    Realtime + RLS + audit pass + viewport QA
```

Reply **"go"** to start Phase E.2, or tell me to reorder.
