## What you saw vs what we'll change

| Symptom | Cause | Fix |
|---|---|---|
| Findings ticked in dialog but no row appears in Findings tab | After Apply we don't refresh the active tab; also defaults are all-off so a single accidental click misses ticks | Pre-tick high-confidence blocks + force a Findings reload on `onApplied` |
| "Execution didn't perform" — a separate Record button | Procedure-execution voice is a second component on the Execution tab | Fold execution into the same Voice-to-Clinical card; one recorder, three intents |
| SOAP feels redundant | Medical/dental history + findings + plan + execution already cover it | Remove SOAP from dialog + ClinicalWorkflowPanel; keep `clinical_notes` table for backward read-only ledger only |
| TabBar awkward at top | Sticks under header, eats vertical space | Move TabBar to **bottom of viewport on desktop** (above page footer/safe area), and on **mobile place it directly above BottomNav**. Full page scroll works because tabbar becomes a fixed bottom strip, not sticky-top. |
| Open-tabs sheet has no Close-all | Only context menu | Add "Close all" button in sheet header |

## Plan

### Step 1 — Smarter proposal defaults
`ClinicalProposalDialog`: pre-tick `findings`, `chart`, `plan` when the AI returns ≥1 entry **and** every entry has a non-empty description. `event`/`knowledge` stay off. User can still untick.

### Step 2 — One voice card, three intents
Rebuild `VoiceClinicalCapture` so the extractor returns BOTH a clinical proposal (findings/chart/plan) AND, if the transcript references existing procedures by tooth ("28 extracted today", "16 composite done"), a list of **execution updates** matched against `procedure_records`. Both surfaces show in the same dialog as separate ticked sections:
- Findings (proposed)
- Chart (proposed)
- Plan — proposed (needs Finalise in Plan tab)
- Execution updates — list of `{procedure → status, completed_teeth, materials}` rows with current→proposed diff
- Optional event note

Drop the standalone "Procedure Execution Voice" card from the Execution tab; replace with a hint pointing to the Voice-to-Clinical card at the top of the panel. Keep `ProcedureExecutionVoice.tsx` as an internal helper called by the unified flow but no longer rendered separately.

### Step 3 — Findings refresh after Apply
`ClinicalWorkflowPanel` already exposes `findingsReloadSignal`; pass an `onApplied` from the dialog that bumps the signal AND `loadProcedures()`/`loadCounts()`.

### Step 4 — Remove SOAP from active UI
- Drop SOAP block from `ClinicalProposalDialog` and from extractor output
- Remove SOAP tab/badge from `ClinicalWorkflowPanel` (lines 252, 374)
- Stop seeding SOAP in voice flow (`VoiceClinicalCapture` no longer reads `extracted.soap`)
- Keep `SOAPNoteEditor` file untouched (legacy `clinical_notes` rows still readable in Ledger)

### Step 5 — TabBar repositioning
- New `TabBar` variant: fixed bottom on desktop (`md:fixed md:bottom-0 md:left-0 md:right-0`), with the desktop main pane gaining `md:pb-10` so content isn't hidden under it.
- On mobile: render TabBar inside `BottomNav` as a horizontally-scrolling row directly above the icon row (still fixed bottom).
- Remove `sticky` + `top: var(--header-h)` so the page scrolls fully.
- Add **"Close all"** button to the open-tabs Sheet header beside the count.

### Step 6 — Earlier remaining items (recap, will be folded into the same loop)
- Plan card "AI proposed" badge: already shipped; double-check rendering on plans that came in before the badge.
- Snap AI Review: already routed through `ClinicalProposalDialog`'s writer; ensure same default-pick behaviour as Step 1.
- Extractor `mode='execution'` branch: now subsumed by Step 2 (single call returns both shapes).

## Kanban (B-4) cross-module review

The B-4 plan added doctor-specific filtering + SLA tracking on the Kanban. How it actually behaves per module today:

| Module | Lane source | Card grouping | SLA clock | Doctor filter | Risk |
|---|---|---|---|---|---|
| Clinical | `treatment_plan_options.status` (proposed → accepted → in_progress → completed) | `patient_id` (= project) | created_at → first transition | `patients.assigned_doctor_id` | Plans with no doctor stay in "unassigned" — easy to lose; needs a **bucket** column. |
| Production | `production_jobs.status` lane map | `display_id` | `due_at` | `production_jobs.assigned_to` | Multi-job patients render twice — already accepted. SLA breach colour only fires if `due_at` set; jobs created without due_at silently never breach. **Fix**: default `due_at = created_at + sla_default_days`. |
| Design | `production_jobs.job_type='design'` slice | same | same | designer_id (sub-role of production) | Designers see same board as production unless filtered; rely on `useUserScope` role projection — verified in `ClinicalExecutionDashboard`. |
| Financial | `invoices.status` (draft → sent → paid → overdue) | `invoice_number` | `due_date` | `invoices.assigned_doctor_id` (doctor of patient) | Overdue not auto-flipped — needs a nightly job or a derived view. Today the lane shows "sent" past due. |
| Appointment | `appointments.status` (scheduled → checked_in → completed → no_show) | `appointment.id` | `appointment.start_at` | `appointments.doctor_id` | Realtime hop required; without `useRealtimePatient` subscription, two doctors can drag the same card. Needs **optimistic-lock** column or `updated_at` guard. |

### Intra-module risks
- All boards write status via `supabase.from(table).update`. No central state-change audit table for board moves → ledger silence. **Mitigation**: pipe every drag through `lib/state-change.ts` so it lands in `patient_notes` like other ledger writes.
- Doctor filter is client-side after query → with >1000 cards Supabase truncates and the doctor sees a partial board. **Mitigation**: push `eq('assigned_doctor_id', ...)` server-side when a filter is active.

### Inter-module flow (the real value)
1. Clinical "Plan accepted" → should move card forward in Clinical AND auto-create Production jobs (already wired via `lib/case-conversion.ts`).
2. Production "Job dispatched" → should auto-create Appointment slot for fitting (currently a manual step).
3. Financial "Invoice paid" → should unblock dispatch (today no gate exists; nothing stops dispatch on unpaid). **Decision needed**: gate or warn-only?
4. Appointment "No-show" → should re-open the Plan card to "follow-up needed" (today it just sits in no_show).

### Workarounds for the gaps above
- Add a thin `kanban_link_event` row written on every board move, listing `from_module`, `to_module`, `effect` so the Inbox can surface "this Plan moved → 2 production jobs spawned" without parsing each table.
- Use existing `entity_links` (memory: dental-os entity-links) instead of inventing a table — same shape.

### Use-cases this unlocks
- A doctor's Kanban shows their patients across **all five modules** in one view, grouped by module column with SLA chips.
- Coordinator sees the inverse: all overdue cards across doctors, with the doctor as the swimlane.
- Lab manager sees production+dispatch only, with financial gate as a warning chip on each card.

### Files touched (read-only confirmed)

- `src/components/quick-capture/ClinicalProposalDialog.tsx` — pre-tick defaults, drop SOAP block, add `onApplied` callback wiring
- `src/components/VoiceClinicalCapture.tsx` — extractor request asks for execution diffs too; pass execution to dialog; remove SOAP read
- `src/components/ProcedureExecutionInline.tsx` — drop standalone voice card, add hint
- `src/components/ClinicalWorkflowPanel.tsx` — remove SOAP tab/badge, refresh findings on dialog apply
- `src/components/TabBar.tsx` — bottom-fixed positioning, "Close all" in sheet
- `src/components/Layout.tsx` — main `pb-` padding to clear bottom tabbar
- `src/components/BottomNav.tsx` — render TabBar slot above icon row on mobile
- `supabase/functions/extract-clinical-from-voice/index.ts` — when `mode='clinical'` and `existing_procedures` provided, also return `execution_updates[]`
- `src/lib/apply-clinical-proposal.ts` — add `execution` pick that updates `procedure_records` (idempotent on existing dedup index)

No DB schema changes. All RLS already in place.

Reply **"go"** to ship Steps 1–6 in one pass.