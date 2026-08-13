import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';
import { buildBrainContext, brainSystemBlock } from '@/lib/ai-brain.server';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export interface TranscriptCorrection {
  from: string;
  to: string;
}

export interface TranscribeAudioResult {
  transcription: string;
  soap: JsonValue;
  icd10_codes: JsonValue;
  /** Raw model transcript before the repair pass (only when it differed). */
  raw_transcription?: string;
  /** Word/phrase level fixes applied by the repair pass, for review/undo. */
  corrections?: TranscriptCorrection[];
}

export interface TranscribeAudioInput {
  audio_base64: string;
  mime_type?: string;
  /** Project (patient) the dictation belongs to — narrows the name lexicon. */
  patient_id?: string;
  /** Module hint used to pick the right knowledge context (clinical, production…). */
  module_tag?: string;
}

export function validateTranscribeAudio(data: unknown): TranscribeAudioInput {
  const d = data as { audio_base64?: string; mime_type?: string; patient_id?: string; module_tag?: string } | null;
  if (!d || !d.audio_base64) throw new Error('No audio data provided');
  return {
    audio_base64: d.audio_base64,
    mime_type: d.mime_type,
    patient_id: typeof d.patient_id === 'string' ? d.patient_id : undefined,
    module_tag: typeof d.module_tag === 'string' ? d.module_tag : undefined,
  };
}

/**
 * Second pass: repair the transcript against the practice vocabulary. Speech
 * models mangle proper nouns, product names, tooth notation and codes; this
 * step fixes them and reports what it changed so the user can verify.
 */
async function repairTranscript(
  transcript: string,
  brainBlock: string,
  userId: string,
): Promise<{ text: string; corrections: TranscriptCorrection[] }> {
  if (!brainBlock || transcript.trim().length < 12) return { text: transcript, corrections: [] };
  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) return { text: transcript, corrections: [] };

  const model = pickModel('clinical');
  try {
    const res = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `You repair speech-to-text transcripts for a dental/orthodontic practice.
Fix ONLY recognition errors: misheard names, product/procedure names, tooth notation (FDI/Universal), measurements and clinical codes.
Never add, remove or rephrase clinical meaning. Never invent facts. Keep the speaker's wording otherwise.
${brainBlock}

Respond with JSON only: {"corrected": string, "corrections": [{"from": string, "to": string}]}`,
          },
          { role: 'user', content: transcript },
        ],
      }),
    });
    if (!res.ok) return { text: transcript, corrections: [] };
    const json = await res.json();
    await recordUsage(supabaseAdmin, { userId, functionName: 'transcript-repair', model, responseJson: json });
    const content = json.choices?.[0]?.message?.content ?? '{}';
    const parsed = JSON.parse(content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()) as {
      corrected?: string;
      corrections?: TranscriptCorrection[];
    };
    const corrected = typeof parsed.corrected === 'string' && parsed.corrected.trim() ? parsed.corrected.trim() : transcript;
    const corrections = Array.isArray(parsed.corrections)
      ? parsed.corrections.filter((c) => c && typeof c.from === 'string' && typeof c.to === 'string').slice(0, 40)
      : [];
    return { text: corrected, corrections };
  } catch {
    return { text: transcript, corrections: [] };
  }
}

export async function handleTranscribeAudio(
  data: TranscribeAudioInput,
  userId: string,
): Promise<TranscribeAudioResult> {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY is not configured');

  const brain = await buildBrainContext({
    patientId: data.patient_id ?? null,
    moduleTag: data.module_tag ?? 'clinical',
  }).catch(() => ({ lexiconPrompt: '', promptContext: '' }));
  const brainBlock = brainSystemBlock(brain);

  const model = pickModel('voice');
  const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: `You are a clinical audio transcription assistant for a dental/orthodontic practice. 
Transcribe the audio accurately. Then extract structured SOAP note fields if the content is clinical.
Return a JSON object with:
- "transcription": the full verbatim transcription text
- "soap": an object with optional keys "subjective", "objective", "assessment", "plan_text" containing relevant extracted text
- "icd10_codes": an array of objects with "code" and "description" if any diagnoses are mentioned

If the audio is not clinical, just return the transcription and empty soap/icd10_codes.
Always respond with valid JSON only, no markdown.
${brainBlock}`,
        },
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              input_audio: {
                data: data.audio_base64,
                format: data.mime_type === 'audio/webm' ? 'webm' : 'wav',
              },
            },
            { type: 'text', text: 'Transcribe this clinical audio recording and extract SOAP note fields.' },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    if (response.status === 429) throw new Error('Rate limited. Please try again in a moment.');
    if (response.status === 402) throw new Error('AI credits exhausted. Please add funds.');
    const errText = await response.text();
    console.error('AI gateway error:', response.status, errText);
    throw new Error(`AI gateway error: ${response.status}`);
  }

  const aiData = await response.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'transcribe-audio', model, responseJson: aiData });
  const content = aiData.choices?.[0]?.message?.content || '';

  let parsed: TranscribeAudioResult;
  try {
    const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const raw = JSON.parse(cleaned) as { transcription?: string; soap?: JsonValue; icd10_codes?: JsonValue };
    parsed = {
      transcription: typeof raw.transcription === 'string' ? raw.transcription : content,
      soap: (raw.soap ?? {}) as JsonValue,
      icd10_codes: (raw.icd10_codes ?? []) as JsonValue,
    };
  } catch {
    parsed = { transcription: content, soap: {}, icd10_codes: [] };
  }

  const repaired = await repairTranscript(parsed.transcription, brainBlock, userId);
  if (repaired.text !== parsed.transcription) {
    parsed.raw_transcription = parsed.transcription;
    parsed.transcription = repaired.text;
    parsed.corrections = repaired.corrections;
  }
  return parsed;
}
