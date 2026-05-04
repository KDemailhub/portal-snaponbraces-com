## What you're hitting right now

1. **Realtime crash on /inbox** — `cannot add postgres_changes callbacks for realtime:qc:<uid> after subscribe()`. Two components mount `useQuickCaptures` on the same screen; both call `supabase.channel('qc:'+uid)`, which returns the **same** already-subscribed channel, then try to add `.on()` again. Crashes.
2. **Two different "+" buttons.** Bottom-nav "New" opens *New Project / New Case / New Invoice*. The floating-dock "+" opens *Quick Capture*. Same icon, different mental models — that's the "shows previous entries" confusion (you tapped one, expected the other).
3. **Voice has no shared brain.** Voice-to-Clinical auto-saves findings, drops chart/SOAP/aligner data, and dumps you into a half-empty plan form. Snap AI Review is a separate dialog. They should be one.

## Plan

### A. Stop the realtime crash (fixes /inbox blank screen)

`useQuickCaptures` → make channel name unique per hook instance: `qc:${user.id}:${useId()}`. Keep the `channelKeyRef` guard. Result: every mount gets its own channel, no shared-channel `.on()`-after-subscribe.

### B. Untangle the "+" buttons

- **Floating-dock "+" (FAB)** stays the **Quick Capture** entry — the universal "speak/snap/type anything, AI sorts later" surface.
- **BottomNav "+" (New)** keeps Project/Case/Invoice but adds a 4th tile **"Quick Capture"** that opens the same sheet. So both paths land in the same place; no dead-end.
- Add a one-line subtitle under the FAB on first open (`localStorage` flag) explaining the workflow.

### C. One AI brain — Confirm-Diff dialog used by Voice **and** Snap

(this is the previous plan, condensed and now wired in for real)

1. Generalise `AICaptureReviewDialog` → `ClinicalProposalDialog` that accepts a `proposal` prop directly. Default all picks **off** — nothing writes silently.
2. Extract `applyClinicalProposal(patientId, picks)` writer in `src/lib/apply-clinical-proposal.ts`. Each block writes its domain row + ONE ledger line. Dedup index already in place.
3. **Voice-to-Clinical** stops auto-inserting. After transcription it opens `ClinicalProposalDialog` showing tickable blocks: Findings · Tooth chart · Plan (proposed) · SOAP · Aligner reconciliation · Knowledge candidate.
4. **Plan block writes a real `treatment_plan_options` row in `status='proposed'`** with auto-name and pre-mapped procedures → Plan tab shows it as an "AI proposed" card with Review & Finalise. *That* is your approval step.
5. **Tooth chart block** updates `clinical_findings.tooth_numbers` + a per-tooth condition note that the Dental Chart already reads, so the chart updates immediately.
6. **SOAP block** writes `clinical_notes`.
7. **Aligner block** upserts `aligner_progress` and logs to ledger.
8. **Edit transcript** before Apply, so "1617 curious" → "16, 17 carious" can be fixed by you (this is a transcription error, not an AI error).

### D. Procedure Execution voice path

- Same recorder embedded in `ProcedureExecutionInline`.
- `extract-clinical-from-voice` gets a `mode` param. With `mode='execution'` it returns `{ updates: [{ match, status, completed_teeth, materials_used, notes }] }`.
- Confirm-Diff dialog shows each procedure update; on apply we update `procedure_records` (existing triggers handle ledger, dedup index keeps it idempotent). Unmatched procedure name → inline "Create procedure_record".

### E. Snap converges on the same dialog

- Snap captures opened from the procedure-execution screen pass `targetHint='execution'` so AI Review proposes execution updates instead of new findings.
- Same `ClinicalProposalDialog` + `applyClinicalProposal` as Voice.
- Result: Voice and Snap leave **identical-looking ledger trails**, and one mental model for the doctor.

### F. Voice context handling (fixes "needs to understand all that's spoken")

- Send the *whole transcript* (not just the last sentence) plus the patient's recent ledger snippet (last 30 days summary) as system context to the extractor. So when you say "the same teeth need restoration", the AI knows which teeth.
- `extract-clinical-from-voice` already returns a `summary` field — surface it at the top of the dialog so you can sanity-check what the AI heard before applying anything.

## Build order

1. **Hot-fix realtime channel** (one-liner in `useQuickCaptures.ts`) — unblocks /inbox today.
2. **BottomNav "+" gains Quick Capture tile** — kills the two-button confusion.
3. **`ClinicalProposalDialog` + `applyClinicalProposal` helper** — generalise from `AICaptureReviewDialog`.
4. **Rewire `VoiceClinicalCapture`** to open the dialog (no auto-write) + pipe `tooth_chart`/`soap`/`plan_name`/`procedures`.
5. **Plan-as-proposed writer** + "AI proposed" badge in `TreatmentPlanOptionsPanel` with Review & Finalise CTA.
6. **`extract-clinical-from-voice` `mode='execution'` branch** + recorder in `ProcedureExecutionInline`.
7. **Snap AI Review switches to `ClinicalProposalDialog`** so both paths converge.
8. **Edit-transcript** + ledger context in extractor prompt.

## Files touched

- `src/hooks/useQuickCaptures.ts` (realtime fix)
- `src/components/BottomNav.tsx` (Quick Capture tile)
- `src/components/quick-capture/AICaptureReviewDialog.tsx` → renamed `ClinicalProposalDialog`
- `src/lib/apply-clinical-proposal.ts` (new — single writer)
- `src/components/VoiceClinicalCapture.tsx` (no auto-write, edit transcript, opens dialog)
- `src/components/ClinicalWorkflowPanel.tsx` (drop autoShowPlanForm path)
- `src/components/TreatmentPlanOptionsPanel.tsx` (AI proposed badge)
- `src/components/ProcedureExecutionInline.tsx` (recorder + dialog)
- `supabase/functions/extract-clinical-from-voice/index.ts` (mode + ledger context)

No DB schema changes — tables and dedup index already exist.

Reply **"go"** for steps 1–4 (hot-fix + capture button + voice dialog), or **"go all"** for 1–8 in one pass.