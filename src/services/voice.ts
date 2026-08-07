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

import { useServerFn } from '@tanstack/react-start';
import { transcribeAudio as transcribeAudioFn } from '@/lib/transcribe-audio.functions';
import { extractCaseFromVoice } from '@/lib/extract-case-from-voice.functions';
import { extractClinicalFromVoice } from '@/lib/extract-clinical-from-voice.functions';

export type VoiceIntent = 'clinical' | 'case';

/**
 * Send a base64 audio blob to the `transcribe-audio` server function.
 * Returns the raw text transcript.
 */
export async function transcribeAudio(audioBase64: string): Promise<string> {
  const result = await transcribeAudioFn({ data: { audio_base64: audioBase64 } });
  const text = result?.transcription;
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
  if (intent === 'case') {
    const result = await extractCaseFromVoice({ data: { transcript, ...context } as never });
    return result as unknown as T;
  }
  const result = await extractClinicalFromVoice({ data: { transcript, ...context } as never });
  return result as unknown as T;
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
