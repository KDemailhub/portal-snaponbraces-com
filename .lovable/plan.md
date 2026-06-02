
## Goal

Three connected fixes, scoped so nothing else regresses:

1. Tooth chart actually **shows** the finding / procedure colors (currently silent).
2. Execution (and findings + plans) can be edited **without voice / without AI**.
3. Voice = pure **speech-to-text** by default. AI extraction is an explicit opt-in. The raw audio can be **Saved** (→ `assets` + Reconciliation Ledger row for that date) or **Discarded**.

No new tables. No schema-breaking changes. Reuses `assets`, `case-files` bucket, `patient_notes`.

---

## 1. Tooth chart — make colors visible

File: `src/components/clinical/ClinicalToothChart.tsx`

Current bug: `fillColor` is set **only** when a dominant procedure exists, so teeth that only have findings render with no fill at all. Border colors require a severity. Many seeded ICD-10 / procedure rows resolve to a color via the hash palette but it's never painted.

Changes (presentation only):

- `renderTooth` chooses fill source in this order:
  1. Dominant completed procedure → solid tint (`alpha 0.5`).
  2. Dominant planned / in-progress procedure → dashed border + medium tint (`alpha 0.22`).
  3. Worst finding (when no procedure) → soft tint of the finding's color (`alpha 0.18`) using `colorMap.forCode(icd10)` with `forName(finding_description)` fallback.
- Border:
  - Severity color when a finding exists (unchanged).
  - Otherwise the dominant procedure color (so a planned crown shows a blue ring, not a gray one).
- Add **two micro-dots** under the tooth number when more than one finding/procedure stacks on the tooth — colored swatches for each extra entry, capped at 3 dots + `+N`. No popover triggers, purely visual; keeps clutter from returning.
- Legend below the chart already exists — extend it to show only colors that are *currently in use on the visible chart* (derive from `stateByTooth`), grouped into "Findings" / "Procedures". Empty state hidden.
- Ensure HSL strings flow through `tint()` correctly — already do.

No DB or hook changes needed; `useClinicalColorMap` already returns finding + procedure presets.

---

## 2. Voice capture = transcript-first, AI optional, audio optional

File: `src/components/clinical/VoiceClinicalCapture.tsx` (replace AI-on-stop behavior).

New flow after `Stop`:

1. Always run `transcribe-audio` (cheap, needed for any text outcome).
2. Open a single **"Voice note"** dialog with three sections:
   - **Transcript** (editable textarea, pre-filled).
   - **Save to** selector: `Ledger entry (default)` · `Attach to finding…` · `Attach to plan…` · `Attach to procedure (execution)…`. The "Attach to…" options lazy-load the patient's recent rows so the user can pick which entity the note belongs to.
   - **Audio**: inline `<audio>` preview + radio `Save audio to assets` / `Discard`.
3. Footer buttons:
   - **Save note** (primary) — writes one `patient_notes` row, source `voice`, body = edited transcript, `tags.audio_asset_id` set if the user chose Save. Also updates the chosen finding/procedure's `notes` when "Attach to…" was used.
   - **AI Analyze** (secondary, lucide `Sparkles`) — only then call `extract-clinical-from-voice` and hand off to the existing `ClinicalProposalDialog`. This is the *only* path that consumes Gemini tokens.
   - **Discard**.

This way the default path costs 0 LLM tokens and matches the user's "voice → text into ledger" requirement.

Audio asset persistence (only when user picks "Save audio"):

- Upload blob to `case-files` bucket at `audio/${patientId}/${noteId}.webm`.
- Insert `assets` row: `case_id = patientId`, `category = 'Audio'`, `file_type = 'audio/webm'`, `original_name = 'voice-YYYYMMDD-HHmm.webm'`, `tags = ['clinical-voice','reconciliation']`, `related_id = note.id`.
- Store `{ audio_asset_id, audio_url }` inside the `patient_notes.tags` JSON so the ledger can render a play button without a join.

Reuses existing RLS — `can_access_patient` already governs both tables.

Delete the now-redundant `ProcedureExecutionVoice.tsx` import comment guard; the unified capture replaces it. Existing inline manual flow stays untouched.

---

## 3. Execution (and findings/plan) — manual is already present, make it the default

File: `src/components/clinical/ProcedureExecutionInline.tsx` is already the manual editor (Play / Complete / billing). No changes needed there.

In `ClinicalWorkflowPanel.tsx`:

- The header chip "Voice-to-Clinical" stays but is **collapsed by default** (just the mic button + label). User must click it to open the recorder. Removes the perception that voice is the only path.
- Inside the Execution tab, keep the existing manual buttons. Selecting teeth on the chart and using the action bar's "Mark progress" popover already calls `onQuickAction('execution', { kind: 'advance_procedure' })` — verify it advances `planned → in_progress → completed` without needing voice. Add a tiny inline "Note" field to the popover (optional) so the user can attach a short manual reconciliation note without going through the dialog.

---

## 4. Reconciliation ledger — show audio + tooth chips

File: `src/components/PatientNotesLedger.tsx` (already renders tooth chips).

- When a row's `tags.audio_asset_id` is set, render an `🎙 Play` button that opens an inline `<audio>` via `useAssetUrl(audio_asset_id)` (existing hook).
- Group by date is already date-bucketed; the saved audio appears in the same date bucket as its transcript note — satisfies "audio should appear in reconciliation ledger for that date".

---

## 5. Assets page surfacing

File: `src/pages/GlobalAssets.tsx` already lists rows from `assets`. Because the new audio rows carry `category='Audio'` and `tags=['clinical-voice']`, they show up automatically. Add `'Audio'` to the category filter chip list if it isn't there. Add an inline `<audio controls>` preview when `file_type` starts with `audio/`.

---

## Technical notes

- Token use: only the secondary **AI Analyze** button hits `extract-clinical-from-voice`. `transcribe-audio` is unchanged (Whisper-cheap) and is the one call needed for any text outcome.
- Reuses existing `case-files` bucket; no new storage bucket, no migration.
- Color logic is fully client-side and deterministic; the same key always resolves to the same HSL, so chart, legend, ledger chip, and Preset editor stay in sync.
- Mobile preserved — chart selection action bar and 2-row arch layout untouched.
- No changes to RLS, edge functions, or shared services beyond the two component files and the ledger renderer.

---

## Files to edit

```text
src/components/clinical/ClinicalToothChart.tsx       (fill/border + legend in-use)
src/components/clinical/VoiceClinicalCapture.tsx     (transcript-first dialog, optional AI, audio save)
src/components/clinical/ClinicalWorkflowPanel.tsx    (collapse voice card by default; small popover note field)
src/components/PatientNotesLedger.tsx                (audio play chip)
src/pages/GlobalAssets.tsx                           (audio preview + category chip)
```

No DB migrations, no edge function changes, no new dependencies.
