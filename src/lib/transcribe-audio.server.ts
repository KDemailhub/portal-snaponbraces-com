import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export interface TranscribeAudioResult {
  transcription: string;
  soap: JsonValue;
  icd10_codes: JsonValue;
}

export function validateTranscribeAudio(data: unknown): { audio_base64: string; mime_type?: string } {
  const d = data as { audio_base64?: string; mime_type?: string } | null;
  if (!d || !d.audio_base64) throw new Error('No audio data provided');
  return { audio_base64: d.audio_base64, mime_type: d.mime_type };
}

export async function handleTranscribeAudio(
  data: { audio_base64: string; mime_type?: string },
  userId: string,
): Promise<TranscribeAudioResult> {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY is not configured');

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
Always respond with valid JSON only, no markdown.`,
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
  return parsed;
}
