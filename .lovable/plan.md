## Direction shift you asked for

You want one **unified Capture surface**, not two parallel things (Snap vs Quick Capture). Here is how they merge cleanly without breaking what already works, plus where the Knowledge Engine fits.

## Unified mental model

```text
                        ┌─────────────────────────┐
                        │       ONE CAPTURE       │
                        │   (voice / photo /      │
                        │   doc / teeth / text)   │
                        └────────────┬────────────┘
                                     │
            ┌────────────────────────┼────────────────────────┐
            │                        │                        │
   No project context         Locked to project          Inside a module
   (global +)                 (Snap QR / chip)           (chart, plan, asset)
            │                        │                        │
            └────────────────────────┴────────────────────────┘
                                     │
                              quick_captures row
                              + attachments + labels
                                     │
                          ┌──────────┴──────────┐
                          │   AI Co-Pilot pass   │
                          │ (transcribe, OCR,    │
                          │  classify, suggest)  │
                          └──────────┬──────────┘
                                     │
                Suggested destinations (chips, ranked):
                ─ Finding   ─ Treatment Plan draft
                ─ Procedure ─ Asset (tagged)
                ─ Event/Note ─ Appointment ─ Invoice line
                ─ Knowledge Engine (if generic / educational)
                                     │
                          Clinician confirms (diff dialog)
                                     │
                          Writes to correct modules
                          + one ledger entry per source
```

Snap QR becomes just **one entry point** into the same capture pipeline, not its own pipeline. The benefits: one inbox, one AI review, one apply flow, no duplicated UI, no duplicated wiring.

## Concrete unification

### A. Single capture component, three entry modes

`QuickCaptureSheet` becomes the only capture UI. It already accepts `lockedPatient`. Add a `mode` prop that only changes header copy and default labels:

- `mode="global"` — current global `+` button. No patient locked, normal search.
- `mode="snap"` — opened by `/snap/:token` and by Patient header chip "Capture for this project". Patient locked; default label `snap`; capture-type chips visible.
- `mode="contextual"` — opened from inside a module (e.g. dental chart, plan editor). Patient locked AND a default `target_hint` set (e.g. `finding`, `plan_section`, `asset`). The hint pre-fills the AI suggestion ranking.

`/snap/:token` page just resolves the token and opens this sheet with `mode="snap"`. The Patient header gets one button **"Capture"** that opens the same sheet with `mode="snap"` and the patient already locked — no scanner needed when you are already on the project.

This collapses 3 surfaces into 1.

### B. Capture type chips drive AI classifier, not separate forms

Inside the sheet, show a thin row of intent chips:

- `Voice note`
- `Intra-oral photo`
- `X-ray`
- `Referral / lab slip`
- `Appointment`
- `Invoice draft`
- `Free text`

Selecting a chip:
- Adds a label (`voice`, `xray`, `referral`, `appointment`, `invoice-draft` …).
- Adjusts the recommended attachment type and AI prompt.
- Does NOT change the underlying schema — still one `quick_captures` row.

This way the user feels guided without us forking storage models.

### C. AI Co-Pilot pass (one edge function, reused everywhere)

New edge function `ai-capture-review` (Lovable AI, default `google/gemini-3-flash-preview`, uses tool calling for structured output):

Input
- `capture_id`
- text body, labels, intent chip
- list of attachments with file_url + mime_type
- optional `patient_id` for context fetch (light: name, age, recent findings count, open plan id)
- optional `target_hint`

Server-side enrichment (no client prompts):
- For audio attachments → call existing `transcribe-audio`.
- For PDF/image referrals → call existing `parse-document`.
- Merge transcript + OCR + body into a single text payload.

Model output (tool schema):
```json
{
  "summary": "short human title",
  "intent": "finding|plan|procedure|asset|event|appointment|invoice|knowledge",
  "findings": [{"description":"…","tooth_numbers":["11","12"],"severity":"mild|moderate|severe","icd10":["K02.1"]}],
  "plan_suggestions": [{"option_name":"…","procedures":[{"procedure_name":"…","tooth_numbers":[],"fee":0,"units":1}]}],
  "procedures": [{"procedure_name":"…","tooth_numbers":[],"status":"planned"}],
  "asset_tags": ["xray","panoramic","upper-arch"],
  "event_note": "single-line timeline entry",
  "appointment": {"when":"ISO","duration_min":30,"reason":"…"},
  "invoice_lines": [{"name":"…","qty":1,"unit_price":0}],
  "kb_candidate": {"is_generic": true, "title":"…", "summary":"…", "tags":[]}
}
```

UI: a `ConfirmDiffDialog`-style review panel listing the AI's proposed writes. Each block has a checkbox; the clinician confirms what to apply. On confirm we run the existing deterministic writers in `AttachToDialog`. Nothing new is invented for storage.

This is the “AI-assisted data entry + media management with suggested wiring” you asked for.

### D. Smart suggestion chips for destinations (live)

Even before the AI pass, show **destination chips** the moment the patient is known, ranked by simple rules:

- Has teeth → `Create finding`
- Has X-ray attachment → `Add to assets (tag: xray)`
- Has audio → `Transcribe and create finding`
- Mentions “refer” or has “referral” label → `Create event + asset`
- Mentions “₹” or “fee” → `Create invoice draft`
- Has open plan → `Append to plan: <name>`
- Has open phase → `Add phase note: <name>`

These reuse `AttachToDialog`'s `Destination` types, so no new write paths.

### E. One ledger entry, always

The double-entry bug is independent of capture. We still fix it:
- DB migration: drop both `trg_procedure_to_note` and `tg_procedure_to_note`, recreate one canonical trigger.
- Add unique partial index `(source, source_ref_id, body) WHERE is_deleted = false AND source <> 'manual'`.
- Visual dedupe in `PatientNotesLedger` keyed on `source|source_ref_id|body`.
- Cleanup script via insert tool to soft-delete old duplicates keeping earliest.

Capture writes go through one path → one ledger row per resulting entity.

## Knowledge Engine — what to feed it (and what NOT to)

The Knowledge Engine (`kb_documents / kb_chunks / kb_tags`, with `kb-ingest` + `kb-query` functions) is intentionally isolated from clinical data. Recommendation: keep that boundary strict.

### Feed it (high value, no PHI risk)

1. **Reference / educational uploads** — protocols, supplier IFUs, training PDFs, compliance docs, SOPs.
2. **Anonymised case templates** — completed plan templates with names/IDs stripped, tagged by procedure type.
3. **Internal playbooks** — billing rules, dispatch rules, vendor SLAs, troubleshooting guides.
4. **Generic snippets from captures** when the AI Co-Pilot marks `kb_candidate.is_generic = true` (e.g. doctor dictated a generic technique tip, not patient-specific). The clinician must explicitly tick "Add to Knowledge" in the diff dialog. PHI fields (name, id, teeth + clinical findings) are stripped server-side before insert.
5. **Finalised SOAP/plan summaries** — only after explicit "Publish to KB (anonymised)" action. Never automatic.

### Do NOT feed it

- Raw patient captures, raw findings, procedures, invoices, appointments.
- Any row with `patient_id`, names, contact info, IDs, billing amounts tied to a person.
- Audio recordings or images that contain identifiable patient context.
- Anything that would let the KB return a patient-specific answer to another user.

### Future use cases the KB unlocks

- **Capture-time hints**: while clinician is typing/dictating, query KB silently for matching protocols/snippets and surface them as "Suggested protocol: …" in the sheet. Clinician can attach the KB reference to the capture (link only, not copy).
- **AI Co-Pilot grounding**: the `ai-capture-review` function calls `kb-query` first, attaches top 3 snippet refs to the prompt context. The model's suggestions become better and cite internal sources.
- **Plan templates**: when AI suggests a treatment plan, it can pull a matching anonymised template from KB and fill it.
- **Onboarding & help**: `VisualGuidePane` can be backed by KB so help content is searchable and updatable without code changes.
- **Vendor / supplier knowledge**: dispatch and production teams query KB for SLAs, packaging rules, IFUs.

### How KB stays safe

- `kb_*` tables remain RLS-isolated; no joins to clinical schema.
- Server-side PHI scrubber before any KB insert (regex on names, phones, emails, patient IDs, plus an LLM "is this generic?" check).
- Audit log every KB insert with the source capture_id (kept only in audit, not in kb_*).
- Admin-only "Publish to KB" UI; clinicians can suggest, admin approves.

## Build order (revised, includes your unification ask)

1. **Stabilise UX**
   - Scanner: gesture-gated camera, paste-first dialog, NotAllowedError UI.
   - One floating dock on mobile (expand-on-tap), Quick Find folds into it.
   - Patient header: action carousel, segmented module tabs + "More sections" sheet.
   - Rename QR vs Scan QR consistently.

2. **Fix data integrity**
   - Migration: dedupe procedure trigger, add unique partial index.
   - Visual dedupe in ledger.
   - Cleanup existing duplicates via insert tool.

3. **Unify capture surface**
   - `QuickCaptureSheet` gains `mode` + intent chips.
   - `/snap/:token` opens the same sheet in `mode="snap"`.
   - Patient header "Capture" chip opens it in `mode="snap"` (no QR needed inside app).
   - In-module "Capture" buttons (chart, plan, asset) open `mode="contextual"`.

4. **AI Co-Pilot review**
   - New edge function `ai-capture-review` (transcribe + OCR + classify + suggest, tool-calling output).
   - `CaptureCard` gets `Review with AI` button.
   - Diff dialog reuses `AttachToDialog` writers per checked block.
   - One ledger entry per applied write.

5. **Knowledge Engine wiring (safe, opt-in)**
   - Add `Suggest from Knowledge` chip in capture sheet (calls `kb-query`, shows top 3 references; attach as link only).
   - Add admin-only `Publish to KB (anonymised)` action on captures and on finalised plans.
   - Server-side PHI scrubber + "is_generic" gate before `kb-ingest`.
   - Wire `ai-capture-review` to ground on KB results.

6. **B-3 / B-4**
   - B-3: tab `+` works on every route; pinned/recent tabs; mobile sheet polish.
   - B-4: same-project move/attach across modules using `patient_id` as the universal key.

7. **QA pass at 390x844, 768, 1366, 1536** before you shift workspace for email config.

## Files likely to change

- `src/components/quick-capture/QuickCaptureSheet.tsx` — `mode`, intent chips, suggestion chips
- `src/components/quick-capture/CaptureCard.tsx` — `Review with AI` button
- `src/components/quick-capture/AttachToDialog.tsx` — diff-mode rendering of AI proposals
- `src/pages/SnapCapture.tsx` — open unified sheet
- `src/components/PatientQRSticker.tsx` — copy + Snap clarity
- `src/pages/PatientDetail.tsx` — header carousel, segmented tabs, "Capture" chip
- `src/components/FloatingDock.tsx` — single expandable dock
- `src/components/MiniHubPill.tsx` — fold into dock on mobile
- `src/components/ScanQRButton.tsx` — gesture-gated, paste-first, error UI
- `src/components/PatientNotesLedger.tsx` — visual dedupe + mobile-safe header
- `src/components/SideRailDrawer.tsx` — repositioned away from dock
- `supabase/functions/ai-capture-review/index.ts` — NEW
- `supabase/migrations/<new>_ledger_dedupe_and_kb_safety.sql` — trigger fix, unique index, KB scrubber helpers
- `supabase/functions/kb-ingest/index.ts` — accept "from_capture" path with PHI scrubber
- `src/services/knowledge.ts` — helpers for `kb-query` from capture sheet

Reply **go** to start with step 1 (UX stabilisation), or pick a different starting step.