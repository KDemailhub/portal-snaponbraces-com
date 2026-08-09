import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export interface ExtractCaseFromVoiceInput {
  transcript: string;
  request_type_options?: string[];
}

export function validateExtractCaseFromVoice(data: unknown): ExtractCaseFromVoiceInput {
  const d = data as { transcript?: unknown; request_type_options?: unknown } | null;
  if (!d || typeof d.transcript !== 'string' || !d.transcript) throw new Error('transcript required');
  return {
    transcript: d.transcript,
    request_type_options: Array.isArray(d.request_type_options) ? (d.request_type_options as string[]) : undefined,
  };
}

export async function handleExtractCaseFromVoice(
  data: ExtractCaseFromVoiceInput,
  userId: string,
): Promise<{ extracted: JsonValue }> {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY not configured');

  const knownTypes: string[] = data.request_type_options ?? [];

  const systemPrompt = `You extract structured dental/orthodontic case briefing data from a doctor's spoken note.
Return ONLY via the tool call. Be conservative: leave fields empty if unsure.
${knownTypes.length ? `Known request types in this clinic: ${knownTypes.join(', ')}. Match best one if mentioned.` : ''}`;

  const model = pickModel('voice');
  const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Transcript:\n${data.transcript}` },
      ],
      tools: [{
        type: 'function',
        function: {
          name: 'extract_case',
          description: 'Extract case briefing fields',
          parameters: {
            type: 'object',
            properties: {
              patient_name: { type: 'string' },
              patient_age: { type: 'number' },
              patient_sex: { type: 'string', enum: ['male', 'female', 'other', ''] },
              request_type: { type: 'string' },
              chief_complaint: { type: 'string' },
              notes: { type: 'string' },
              clinic_name: { type: 'string' },
              doctor_name: { type: 'string' },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { name: { type: 'string' }, qty: { type: 'number' } },
                  required: ['name'],
                },
              },
            },
            additionalProperties: false,
          },
        },
      }],
      tool_choice: { type: 'function', function: { name: 'extract_case' } },
    }),
  });

  if (!response.ok) {
    if (response.status === 429) throw new Error('Rate limited');
    if (response.status === 402) throw new Error('AI credits exhausted');
    const t = await response.text();
    console.error('AI gateway error:', response.status, t);
    throw new Error(`AI gateway error ${response.status}`);
  }

  const respData = await response.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'extract-case-from-voice', model, responseJson: respData });
  const toolCall = respData.choices?.[0]?.message?.tool_calls?.[0];
  let extracted: JsonValue = {};
  if (toolCall?.function?.arguments) {
    try {
      extracted = JSON.parse(toolCall.function.arguments) as unknown as JsonValue;
    } catch {
      extracted = {};
    }
  }

  return { extracted };
}
