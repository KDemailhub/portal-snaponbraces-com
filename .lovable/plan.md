

User wants all 4 remaining ideas from Top 5 (excluding Stepper). Plus they want a stepper alternative that doesn't add clicks.

The 4 to build:
1. Inline patient resolver — live-search existing patients as user types name; show "Continue existing project?" card with active phases; one-click to use existing patient_id
2. Voice-to-case — mic button → record → transcribe via existing transcribe-audio function → Gemini extracts patient name/age/sex/complaint/request type/items → auto-fills form
3. Full-page drag-and-drop with auto-tagging — overlay drop zone covers entire page; on drop, upload + AI auto-tags photos (intraoral/extraoral/STL) using existing tag taxonomy
4. Auto-save drafts + resume tray — debounced auto-save every 2s to case_requests with is_submitted=false; "Drafts (N)" tray top-right with resume

Stepper alternative (no extra clicks): **Smart Sectioned Single-Page with Sticky Mini-Map** — keep the single-form scroll, but add:
- Sticky right-side mini-map (desktop) / top progress chips (mobile) showing the 3 logical groups (Who/What/Why) with completion dots
- Auto-collapse completed sections to compact summary cards (click to re-expand)
- Smooth scroll-to-section on chip click
- Keeps zero extra clicks but adds visual orientation + progress feedback

Let me check CaseSubmission briefly to understand structure.

Files to modify/create:
- `src/pages/CaseSubmission.tsx` — major: integrate all 4 + sectioned mini-map
- `src/components/CaseSubmission/PatientResolver.tsx` — NEW inline live-search
- `src/components/CaseSubmission/VoiceCaseCapture.tsx` — NEW mic + transcribe + AI extract
- `src/components/CaseSubmission/PageDropZone.tsx` — NEW full-page drop overlay
- `src/components/CaseSubmission/DraftsTray.tsx` — NEW top-right drafts dropdown
- `src/components/CaseSubmission/SectionMiniMap.tsx` — NEW sticky progress
- `supabase/functions/extract-case-from-voice/index.ts` — NEW edge function: Whisper transcript → Gemini structured extraction → JSON
- `supabase/functions/auto-tag-image/index.ts` — NEW: Gemini vision → returns tag from CLINICAL_TAG_PRESETS
- Hook `useDraftAutosave.ts` — debounced 2s save

Tech choices:
- Use Lovable AI Gateway (already set up) for both voice extraction and image tagging — google/gemini-2.5-flash for text, google/gemini-2.5-flash for vision
- Reuse existing `transcribe-audio` edge function for Whisper
- Drafts: query `case_requests` where `user_id = me AND is_submitted = false AND is_deleted = false` ordered by updated_at
- Patient resolver: query `patients` filtered via RLS (already scoped) with `ilike` on patient_name; debounce 300ms

# Case Submission UX Overhaul — 4 Power Features + Smart Layout

## What we're building

### 1. Inline Patient Resolver (no duplicates)
As user types Patient Name, debounced live-search against `patients` (RLS-scoped). If matches found, show a soft inline card under the field:

> 👤 **John Doe** · 34yo · last visit 3 days ago · 2 active phases
> [Continue this project] [No, new patient]

Picking "Continue" sets `patient_id` on the case request so submission links to existing record instead of creating a duplicate.

### 2. Voice-to-Case Briefing
Big mic button at top of form: "🎙 Record case briefing".
- Records audio (reuses existing `AudioRecorder` component)
- Sent to `transcribe-audio` edge function (already exists)
- Transcript fed to new `extract-case-from-voice` edge function → Gemini 2.5 Flash with structured schema → returns `{ patient_name, patient_age, patient_sex, request_type, chief_complaint, items[] }`
- Auto-fills all matching form fields with a subtle highlight + toast: "Filled from voice — review and submit"

### 3. Full-Page Drag-and-Drop with AI Auto-Tagging
- Wrap the page with a drop listener; when files dragged anywhere, show a full-page overlay: "Drop files to attach"
- On drop: upload to `case-files` bucket, attach to the case
- For images, call new `auto-tag-image` edge function → Gemini vision returns best matching tag from `CLINICAL_TAG_PRESETS` (Intraoral Frontal, Right Buccal, Panoramic, etc.)
- Tag is auto-applied; user can override via existing `TagSelector`

### 4. Auto-Save Drafts + Resume Tray
- New `useDraftAutosave` hook: debounced 2-second save to `case_requests` with `is_submitted=false`, `is_deleted=false`
- Save indicator next to title: "Saved 2s ago" / "Saving…"
- Top-right "📋 Drafts (3)" dropdown listing user's unsubmitted drafts ordered by `updated_at`. One-click to load any draft into the form.

### Stepper alternative — Smart Sectioned Layout (no extra clicks)
Instead of a multi-step wizard:
- Form stays single-scroll (existing behavior, no extra clicks)
- Add **sticky right mini-map** (desktop) / **top progress chips** (mobile) with 3 groups: **Who** · **What** · **Why**
- Each group shows a completion dot (empty/partial/complete)
- Clicking a chip smooth-scrolls to that section
- Once a section's required fields are filled, it auto-collapses into a compact summary card (e.g., "Who: John Doe · 34 · Acme Clinic · ✏ Edit"). Click to re-expand.
- Net result: orientation + progress feedback, zero added clicks, less visual scroll fatigue

## Files to Create / Modify

| File | Purpose |
|---|---|
| `src/pages/CaseSubmission.tsx` | Integrate all features + sectioned layout |
| `src/components/case-submission/PatientResolver.tsx` | Live-search & link |
| `src/components/case-submission/VoiceCaseCapture.tsx` | Mic + AI fill |
| `src/components/case-submission/PageDropZone.tsx` | Full-page DnD overlay |
| `src/components/case-submission/DraftsTray.tsx` | Top-right drafts dropdown |
| `src/components/case-submission/SectionMiniMap.tsx` | Sticky progress + collapse |
| `src/hooks/useDraftAutosave.ts` | Debounced save + status |
| `supabase/functions/extract-case-from-voice/index.ts` | Transcript → structured fields (Gemini 2.5 Flash) |
| `supabase/functions/auto-tag-image/index.ts` | Image → tag (Gemini 2.5 Flash vision) |
| `supabase/config.toml` | Register new functions with `verify_jwt = true` |

## Tech Notes
- AI: Lovable AI Gateway (`LOVABLE_API_KEY`, already set), `google/gemini-2.5-flash`
- Voice transcription: existing `transcribe-audio` edge function
- Storage: existing `case-files` bucket
- Tag taxonomy: `src/lib/tag-presets.ts` (existing)
- Patient query: already RLS-scoped via `can_access_patient`
- Drafts: existing `case_requests` table, `is_submitted=false`

## Implementation Order
1. Edge functions (voice extract + image auto-tag)
2. Auto-save hook + Drafts Tray
3. Patient Resolver
4. Voice Capture component
5. Page-level DnD overlay
6. Section mini-map + collapse
7. Wire all into `CaseSubmission.tsx`

