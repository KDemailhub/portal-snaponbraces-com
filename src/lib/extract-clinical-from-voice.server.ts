import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';
import { buildBrainContext, brainSystemBlock } from '@/lib/ai-brain.server';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export interface ExtractClinicalFromVoiceInput {
  transcript: string;
  known_procedures?: string[];
  mode?: string;
  ledger_context?: string;
  existing_procedures?: Array<{ name: string; status: string; teeth?: string[] }>;
  patient_id?: string;
}

export function validateExtractClinicalFromVoice(data: unknown): ExtractClinicalFromVoiceInput {
  const d = data as
    | {
        transcript?: unknown;
        known_procedures?: unknown;
        mode?: unknown;
        ledger_context?: unknown;
        existing_procedures?: unknown;
        patient_id?: unknown;
      }
    | null;
  if (!d || typeof d.transcript !== 'string' || !d.transcript) throw new Error('transcript required');
  return {
    transcript: d.transcript,
    known_procedures: Array.isArray(d.known_procedures) ? (d.known_procedures as string[]) : undefined,
    mode: typeof d.mode === 'string' ? d.mode : undefined,
    ledger_context: typeof d.ledger_context === 'string' ? d.ledger_context : undefined,
    existing_procedures: Array.isArray(d.existing_procedures)
      ? (d.existing_procedures as Array<{ name: string; status: string; teeth?: string[] }>)
      : undefined,
    patient_id: typeof d.patient_id === 'string' ? d.patient_id : undefined,
  };
}

const CLINICAL_TOOL = {
  type: 'function' as const,
  function: {
    name: 'extract_clinical',
    description: 'Extract clinical findings, plan, and procedures',
    parameters: {
      type: 'object',
      properties: {
        findings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              tooth_numbers: { type: 'array', items: { type: 'string' } },
              description: { type: 'string' },
              icd10_codes: { type: 'array', items: { type: 'string' } },
              severity: { type: 'string', enum: ['mild', 'moderate', 'severe'] },
            },
            required: ['description'],
          },
        },
        soap: {
          type: 'object',
          properties: {
            subjective: { type: 'string' },
            objective: { type: 'string' },
            assessment: { type: 'string' },
            plan_text: { type: 'string' },
          },
        },
        tooth_chart: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              tooth: { type: 'string' },
              condition: { type: 'string' },
              surfaces: { type: 'array', items: { type: 'string', enum: ['M', 'O', 'D', 'B', 'L', 'I'] } },
              note: { type: 'string' },
            },
            required: ['tooth', 'condition'],
          },
        },
        plan_name: { type: 'string' },
        procedures: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              procedure_name: { type: 'string' },
              tooth_numbers: { type: 'array', items: { type: 'string' } },
              fee: { type: 'number' },
              units: { type: 'number' },
            },
            required: ['procedure_name'],
          },
        },
        aligner_reconciliation: {
          type: 'object',
          properties: {
            current_step: { type: 'number' },
            next_step: { type: 'number' },
            tracking: { type: 'string', enum: ['on_track', 'off_track', 'behind', 'ahead'] },
            issues: { type: 'array', items: { type: 'string' } },
            next_change_date: { type: 'string' },
          },
        },
        summary: { type: 'string' },
        transcript_excerpt: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
};

const EXECUTION_TOOL = {
  type: 'function' as const,
  function: {
    name: 'extract_execution',
    description: "Extract procedure execution updates from a clinician's spoken note during/after treatment",
    parameters: {
      type: 'object',
      properties: {
        updates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              match: { type: 'string', description: 'Procedure name as best matched from the known list' },
              status: { type: 'string', enum: ['in_progress', 'completed'] },
              completed_teeth: { type: 'array', items: { type: 'string' } },
              materials_used: { type: 'array', items: { type: 'string' } },
              notes: { type: 'string' },
            },
            required: ['match'],
          },
        },
        summary: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
};

export async function handleExtractClinicalFromVoice(
  data: ExtractClinicalFromVoiceInput,
  userId: string,
): Promise<{ extracted: JsonValue; mode: string }> {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY not configured');

  const { transcript, ledger_context, existing_procedures } = data;
  const knownProcs: string[] = data.known_procedures ?? [];
  const isExecution = data.mode === 'execution';
  const isUnified = data.mode === 'unified';

  const UNIFIED_TOOL = (() => {
    const base = JSON.parse(JSON.stringify(CLINICAL_TOOL));
    base.function.name = 'extract_unified';
    base.function.description = 'Extract findings, plan, chart AND execution updates against existing procedures';
    base.function.parameters.properties.execution = {
      type: 'object',
      properties: { updates: EXECUTION_TOOL.function.parameters.properties.updates },
    };
    return base;
  })();

  const tool = isUnified ? UNIFIED_TOOL : isExecution ? EXECUTION_TOOL : CLINICAL_TOOL;

  const existingProcsBlob =
    Array.isArray(existing_procedures) && existing_procedures.length
      ? `\nExisting procedure_records on this patient (match against these for the execution.updates list):\n${existing_procedures
          .map((p) => `- ${p.name} [${p.status}]${p.teeth?.length ? ` teeth ${p.teeth.join(',')}` : ''}`)
          .join('\n')}`
      : '';

  const systemPrompt = isExecution
    ? `You extract procedure-execution updates from a clinician's spoken note.
Match each spoken procedure to one item in the known list when possible.
Tooth numbers must use FDI notation. Be conservative — leave fields empty if unsure.
Known procedures (current plan / records): ${knownProcs.join(', ') || '(none provided)'}.
Return ONLY via the tool call.`
    : isUnified
    ? `You extract structured dental clinical workflow data from a clinician's spoken note.
Tooth numbers must use FDI notation.
If the clinician describes findings or treatment intent → fill findings/plan/tooth_chart/procedures.
If the clinician describes work done DURING/AFTER a procedure (e.g. "16 composite done", "28 extracted today") → also populate execution.updates, matching against the existing procedure list below. Set status to 'in_progress' or 'completed'. Be conservative — only include execution updates that clearly map to an existing procedure.
${knownProcs.length ? `Known fee items: ${knownProcs.join(', ')}.` : ''}${existingProcsBlob}
Return ONLY via the tool call.`
    : `You extract structured dental clinical workflow data from a clinician's spoken note.
Tooth numbers must use FDI notation (e.g. 16, 26, 36, 46 for first molars; 11-18 upper right; 21-28 upper left; 31-38 lower left; 41-48 lower right; deciduous 51-85).
Severity: mild | moderate | severe. Be conservative — leave fields empty if unsure.
${knownProcs.length ? `Known procedures in this clinic: ${knownProcs.join(', ')}. Match best ones if mentioned.` : ''}
Return ONLY via the tool call.`;

  const userMsg = ledger_context
    ? `Patient's recent ledger (last 30d, for context only — do NOT echo back):\n${ledger_context}\n\nTranscript:\n${transcript}`
    : `Transcript:\n${transcript}`;

  // Practice vocabulary + hidden global guidance, so diagnoses/codes/procedures
  // can be suggested even when the local catalogue is thin.
  const brain = await buildBrainContext({ patientId: data.patient_id ?? null, moduleTag: 'clinical' }).catch(() => ({
    lexiconPrompt: '',
    promptContext: '',
  }));
  const brainBlock = brainSystemBlock(brain);
  const fullSystemPrompt = brainBlock
    ? `${systemPrompt}\n\n${brainBlock}\nWhen a diagnosis, ICD code or procedure is clinically implied but absent from the known lists, you may still propose it — keep it conservative and accurate.`
    : systemPrompt;

  const model = pickModel('clinical');
  const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: fullSystemPrompt },
        { role: 'user', content: userMsg },
      ],
      tools: [tool],
      tool_choice: { type: 'function', function: { name: tool.function.name } },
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
  await recordUsage(supabaseAdmin, { userId, functionName: 'extract-clinical-from-voice', model, responseJson: respData });
  const toolCall = respData.choices?.[0]?.message?.tool_calls?.[0];
  let extracted: JsonValue = {};
  if (toolCall?.function?.arguments) {
    try {
      extracted = JSON.parse(toolCall.function.arguments) as unknown as JsonValue;
    } catch {
      extracted = {};
    }
  }

  return { extracted, mode: isUnified ? 'unified' : isExecution ? 'execution' : 'clinical' };
}
