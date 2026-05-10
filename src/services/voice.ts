/**
 * services/voice.ts — shared transcript + intent pipeline.
 *
 * Three components used to repeat the same `transcribe-audio` →
 * `extract-*-from-voice` flow inline:
 *   - components/clinical/VoiceClinicalCapture.tsx
 *   - components/clinical/ProcedureExecutionVoice.tsx
 *   - components/case-submission/VoiceCaseCapture.tsx
 *
 * They differ only in:
 *   - which extraction edge function to call ('clinical' | 'case')
 *   - the context payload merged into the extract request
 *
 * Adopt incrementally — these helpers are additive and fully typed.
 */

import { supabase } from '@/integrations/supabase/client';

export type VoiceIntent = 'clinical' | 'case';

const EXTRACTOR: Record<VoiceIntent, string> = {
  clinical: 'extract-clinical-from-voice',
  case: 'extract-case-from-voice',
};

/**
 * Send a base64 audio blob to the `transcribe-audio` edge function.
 * Returns the raw text transcript.
 */
export async function transcribeAudio(audioBase64: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('transcribe-audio', {
    body: { audio: audioBase64 },
  });
  if (error) throw new Error(error.message || 'Transcription failed');
  const text = (data as { text?: string } | null)?.text;
  if (!text) throw new Error('Empty transcript');
  return text;
}

/**
 * Run the appropriate extractor against a transcript and any caller context.
 * Returns whatever JSON the extractor produced — shape is intent-specific.
 */
export async function extractFromTranscript<T = unknown>(
  intent: VoiceIntent,
  transcript: string,
  context: Record<string, unknown> = {}
): Promise<T> {
  const fn = EXTRACTOR[intent];
  const { data, error } = await supabase.functions.invoke(fn, {
    body: { transcript, ...context },
  });
  if (error) throw new Error(error.message || `${fn} failed`);
  return data as T;
}

/**
 * One-shot helper: blob → transcript → extracted payload.
 * Pass the whole `Blob` and an intent. Optional `context` is forwarded to the
 * extractor (e.g. `{ patient_id, plan_id, phase_id }`).
 */
export async function captureVoice<T = unknown>(
  audio: Blob,
  intent: VoiceIntent,
  context: Record<string, unknown> = {}
): Promise<{ transcript: string; data: T }> {
  const audioBase64 = await blobToBase64(audio);
  const transcript = await transcribeAudio(audioBase64);
  const data = await extractFromTranscript<T>(intent, transcript, context);
  return { transcript, data };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      // strip the `data:audio/...;base64,` prefix
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
