

# AI Voice Transcription + Application Perfection Plan

## Current State Assessment

1. **AudioRecorder exists** but calls a `transcribe-audio` edge function that **does not exist** — transcription silently fails and falls back to Web Speech API (browser-only, unreliable)
2. **`clinical_notes` table** already has `voice_recording_url` column but it's **never populated** — SOAPNoteEditor has no audio recording integration
3. **AudioRecorder is only used in PlanEditor** (design module) — not in clinical SOAP notes where it's most needed
4. **No consultation recording storage** — audio blobs are created but never uploaded to Supabase Storage
5. **No AI-powered transcription backend** — the existing `ai-clinical-notes` function handles text analysis but not audio-to-text

## Plan

### 1. Create `transcribe-audio` Edge Function
**File**: `supabase/functions/transcribe-audio/index.ts`
- Accept base64-encoded audio from the client
- Use Lovable AI (Gemini 3 Flash) with audio transcription capabilities to convert speech to text
- Return structured transcription with timestamps
- Handle rate limits (429) and credit exhaustion (402) gracefully

### 2. Integrate AudioRecorder into SOAPNoteEditor
**File**: `src/components/SOAPNoteEditor.tsx`
- Add a "Voice Record" button that opens the AudioRecorder inline
- When recording completes and transcription is approved:
  - Upload the audio blob to `case-files` storage bucket under `clinical-audio/{patientId}/{noteId}.webm`
  - Save the storage URL to `clinical_notes.voice_recording_url`
  - Pre-fill SOAP fields with AI-extracted structured data (subjective/objective/assessment/plan)
- Show playback controls for existing recordings on saved notes
- Pass `onAIAnalysis` callback to auto-populate SOAP fields from transcription

### 3. Upload Audio to Storage + Link to Clinical Notes
**File**: `src/components/SOAPNoteEditor.tsx`
- After save, upload audio blob to `case-files/clinical-audio/{patientId}/{timestamp}.webm`
- Store the public URL in `voice_recording_url`
- Display an audio player when viewing existing notes that have recordings

### 4. Clinical Notes Voice Timeline
**File**: `src/pages/ClinicalNotes.tsx`
- Show audio playback icon on note cards that have `voice_recording_url`
- Allow inline playback without opening the full note

### 5. Consultation Recording Proof System
**File**: `src/components/SOAPNoteEditor.tsx`
- Add a "Record Consultation" mode separate from quick voice notes
- Longer recording with live transcription display
- Auto-save audio every 60 seconds to prevent data loss
- Mark notes as `ai_generated: true` when populated from transcription
- Show "AI Transcribed" badge and link to original audio for verification

### 6. Additional Improvements Identified

**a. Global Search Enhancement** (`src/components/CommandPalette.tsx`)
- Add search across clinical notes, findings, and procedures — not just patients/plans
- Add keyboard shortcuts display in palette

**b. Offline-Resilient Recording**
- Queue audio uploads when offline; retry on reconnect using navigator.onLine events
- Show upload status indicator on notes with pending audio

**c. Bulk Voice Notes for Rounds**
- Allow doctor to record notes for multiple patients in sequence without leaving the dashboard
- Quick-switch patient context during recording sessions

## Files to Create/Modify

| File | Action |
|---|---|
| `supabase/functions/transcribe-audio/index.ts` | **New**: AI-powered audio transcription using Lovable AI |
| `src/components/SOAPNoteEditor.tsx` | Add voice recording, audio upload, playback, AI auto-fill |
| `src/components/AudioRecorder.tsx` | Fix fallback transcription, add consultation mode, auto-save |
| `src/pages/ClinicalNotes.tsx` | Add audio playback indicators on note cards |
| `src/components/CommandPalette.tsx` | Expand search to clinical notes, findings, procedures |

## Technical Details

- **Transcription approach**: Send base64 audio to edge function → Lovable AI Gemini 3 Flash (supports audio input) extracts text → return structured JSON
- **Storage path**: `case-files/clinical-audio/{patientId}/{noteId}.webm`
- **Existing infrastructure**: `voice_recording_url` column already exists; `case-files` bucket is public; `ai-clinical-notes` function already does structured extraction
- **Security**: Audio files follow same RLS as patient data via `can_access_patient` helper

## Implementation Order
1. Create `transcribe-audio` edge function
2. Integrate AudioRecorder into SOAPNoteEditor with storage upload
3. Add playback controls for existing recordings
4. Clinical notes list audio indicators
5. Command palette search expansion

