import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { callAi, AiGatewayError } from '@/lib/ai-gateway.server';

export interface AiClinicalNotesInput {
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan_text?: string;
  transcription?: string;
}

export function validateAiClinicalNotes(data: unknown): AiClinicalNotesInput {
  const d = (data ?? {}) as AiClinicalNotesInput;
  return {
    subjective: d.subjective,
    objective: d.objective,
    assessment: d.assessment,
    plan_text: d.plan_text,
    transcription: d.transcription,
  };
}

export async function handleAiClinicalNotes(data: AiClinicalNotesInput, userId: string) {
  const { subjective, objective, assessment, plan_text, transcription } = data;

  const inputText = transcription || [
    subjective && `Subjective: ${subjective}`,
    objective && `Objective: ${objective}`,
    assessment && `Assessment: ${assessment}`,
    plan_text && `Plan: ${plan_text}`,
  ].filter(Boolean).join('\n');

  const systemPrompt = `You are a dental clinical AI assistant. Given clinical findings, generate:
1. A concise clinical assessment/diagnosis
2. A treatment plan
3. Relevant ICD-10 codes (dental-specific, e.g. K02.x for caries, K05.x for periodontal, etc.)

If the input is a voice transcription of a consultation, extract structured SOAP notes from it.

Respond in JSON with this structure:
{
  "subjective": "extracted subjective findings (if from transcription)",
  "objective": "extracted objective findings (if from transcription)",  
  "assessment": "clinical assessment/diagnosis",
  "plan_text": "recommended treatment plan",
  "icd10_codes": ["K02.1", "K05.3"]
}

Only include subjective/objective if processing a raw transcription. For structured input, focus on assessment, plan_text, and icd10_codes.
icd10_codes must always be an array of plain strings (code only, no objects).
Always respond with valid JSON only, no markdown.`;

  const result = await callAi({
    adminClient: supabaseAdmin,
    userId,
    functionName: 'ai-clinical-notes',
    intent: 'clinical',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: inputText },
    ],
  });

  if (!result.ok) throw new AiGatewayError(result);
  const content = result.content;

  let parsed;
  try {
    const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    parsed = { assessment: content, plan_text: '', icd10_codes: [] };
  }

  if (Array.isArray(parsed.icd10_codes)) {
    parsed.icd10_codes = parsed.icd10_codes.map((c: unknown) =>
      typeof c === 'object' && c !== null ? (c as { code?: string }).code || '' : String(c),
    ).filter(Boolean);
  }

  return parsed;
}
