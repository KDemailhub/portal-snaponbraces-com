import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { recordUsage, pickModel } from '@/lib/ai-gateway.server';
import { preCheckCapOrThrow } from '@/lib/ai-gateway.server';
import { buildBrainContext, brainSystemBlock } from '@/lib/ai-brain.server';


export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export function validateAiCaptureReview(data: unknown): { capture_id: string } {
  const d = data as { capture_id?: string } | null;
  if (!d?.capture_id) throw new Error('capture_id required');
  return { capture_id: d.capture_id };
}

const SYSTEM = `You are a dental clinic AI co-pilot. Convert a single capture (text + media metadata) into structured suggestions a clinician will confirm before writing.
Be conservative: only emit a section if you have real evidence. Use FDI tooth notation when you list teeth. Dates ISO 8601.
Money: only fill "billing" when an amount is actually spoken or written. Put the ISO currency code the speaker used in billing.currency; leave it blank when no currency was named — never guess one.
Prescriptions: only when a medicine is actually named. Never invent a drug, dose or duration.
Follow-up: convert a spoken interval ("come back in two weeks") into followup.days.
patient_detection: if a patient/person name is spoken as the subject of the capture, report it verbatim in spoken_name. Never guess a name that was not said, and never output an identifier.
Do NOT invent patient identifiers. Do NOT include personal data in kb_candidate.`;


const TOOL = {
  type: 'function',
  function: {
    name: 'propose_capture_destinations',
    description: 'Structured destinations for a captured note',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One-line human title for this capture' },
        primary_intent: {
          type: 'string',
          enum: ['finding', 'plan', 'procedure', 'asset', 'event', 'appointment', 'invoice', 'knowledge', 'note'],
        },
        findings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              description: { type: 'string' },
              tooth_numbers: { type: 'array', items: { type: 'string' } },
              severity: { type: 'string', enum: ['mild', 'moderate', 'severe', 'unspecified'] },
            },
            required: ['description'],
            additionalProperties: false,
          },
        },
        plan_suggestions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              option_name: { type: 'string' },
              procedures: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    procedure_name: { type: 'string' },
                    tooth_numbers: { type: 'array', items: { type: 'string' } },
                    fee: { type: 'number' },
                    units: { type: 'integer' },
                  },
                  required: ['procedure_name'],
                  additionalProperties: false,
                },
              },
            },
            required: ['option_name', 'procedures'],
            additionalProperties: false,
          },
        },
        asset_tags: { type: 'array', items: { type: 'string' } },
        event_note: { type: 'string', description: 'One-line timeline entry, blank if none' },
        appointment: {
          type: 'object',
          properties: {
            when: { type: 'string', description: 'ISO datetime (best-effort)' },
            duration_min: { type: 'integer' },
            reason: { type: 'string' },
          },
          additionalProperties: false,
        },
        invoice_lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              qty: { type: 'integer' },
              unit_price: { type: 'number' },
            },
            required: ['name'],
            additionalProperties: false,
          },
        },
        prescriptions: {
          type: 'array',
          description: 'Only medicines actually named in the capture.',
          items: {
            type: 'object',
            properties: {
              medication: { type: 'string' },
              dosage: { type: 'string' },
              frequency: { type: 'string' },
              duration: { type: 'string' },
              instructions: { type: 'string' },
            },
            required: ['medication'],
            additionalProperties: false,
          },
        },
        billing: {
          type: 'object',
          description: 'Only when an amount was actually stated.',
          properties: {
            currency: { type: 'string', description: 'ISO code the speaker used; blank if none was named' },
            total_amount: { type: 'number' },
            paid_amount: { type: 'number' },
            payment_method: { type: 'string' },
            note: { type: 'string' },
          },
          additionalProperties: false,
        },
        followup: {
          type: 'object',
          description: 'Only when a return interval was stated.',
          properties: {
            days: { type: 'integer' },
            purpose: { type: 'string' },
          },
          additionalProperties: false,
        },
        patient_detection: {
          type: 'object',
          description: 'A person named as the subject of this capture, verbatim. Omit if none was spoken.',
          properties: {
            spoken_name: { type: 'string' },
            confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
          },
          additionalProperties: false,
        },
        kb_candidate: {
          type: 'object',
          description: 'Set only if the capture contains generic, non-PHI clinical knowledge worth indexing.',
          properties: {
            is_generic: { type: 'boolean' },
            title: { type: 'string' },
            summary: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['is_generic'],
          additionalProperties: false,
        },
      },
      required: ['summary', 'primary_intent'],
      additionalProperties: false,
    },
  },
} as const;


const MODEL = pickModel('chat');

async function callLovable(messages: unknown[], userId: string): Promise<JsonValue> {
  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY not configured');
  const res = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages,
      tools: [TOOL],
      tool_choice: { type: 'function', function: { name: 'propose_capture_destinations' } },
    }),
  });
  if (res.status === 429) throw new Error('Rate limited, try again shortly.');
  if (res.status === 402) throw new Error('AI credits exhausted. Top up in Lovable workspace.');
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`AI gateway ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'ai-capture-review', model: MODEL, responseJson: data });
  const tc = data.choices?.[0]?.message?.tool_calls?.[0];
  if (!tc?.function?.arguments) throw new Error('No structured output');
  try {
    return JSON.parse(tc.function.arguments) as unknown as JsonValue;
  } catch {
    throw new Error('Bad JSON from model');
  }
}

export async function handleAiCaptureReview(
  data: { capture_id: string },
  userId: string,
): Promise<{ capture_id: string; proposal: JsonValue }> {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const { data: cap, error: capErr } = await supabaseAdmin
    .from('quick_captures')
    .select('id, body_text, teeth, labels, suggested_patient_id, captured_at, event_name, quick_capture_attachments(file_url, file_name, file_type)')
    .eq('id', data.capture_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (capErr || !cap) throw new Error('capture not found');

  let patientCtx: { age?: number; sex?: string; chief_complaint?: string } | null = null;
  if (cap.suggested_patient_id) {
    const { data: p } = await supabaseAdmin
      .from('patients')
      .select('patient_age, patient_sex')
      .eq('id', cap.suggested_patient_id)
      .maybeSingle();
    const { data: dh } = await supabaseAdmin
      .from('dental_history')
      .select('chief_complaint')
      .eq('patient_id', cap.suggested_patient_id)
      .maybeSingle();
    patientCtx = p
      ? { age: p.patient_age ?? undefined, sex: p.patient_sex ?? undefined, chief_complaint: dh?.chief_complaint ?? undefined }
      : null;
  }

  const teethList = Array.isArray(cap.teeth)
    ? (cap.teeth as Array<{ teeth?: string[] }>).flatMap((t) => t?.teeth ?? [])
    : [];
  const atts = (cap.quick_capture_attachments ?? []) as Array<{ file_name?: string; file_type?: string }>;
  const attSummary = atts.map((a) => `- ${a.file_name ?? 'file'} (${a.file_type ?? 'unknown'})`).join('\n') || '(none)';

  const userPrompt = [
    `Capture text: ${cap.body_text ?? '(empty)'}`,
    `Labels: ${(cap.labels ?? []).join(', ') || '(none)'}`,
    `Teeth: ${teethList.join(', ') || '(none)'}`,
    `Event name: ${cap.event_name ?? '(none)'}`,
    `Captured at: ${cap.captured_at ?? '(unspecified)'}`,
    `Attachments:\n${attSummary}`,
    patientCtx
      ? `Patient context (no name): age=${patientCtx.age ?? '?'} sex=${patientCtx.sex ?? '?'} chief_complaint=${patientCtx.chief_complaint ?? '?'}`
      : 'Patient: not yet linked',
    '',
    'Propose destinations now.',
  ].join('\n');

  // Practice vocabulary + internal-only model guidance, so spoken product,
  // procedure and code names come back spelled the way this clinic uses them.
  const brain = await buildBrainContext({
    patientId: cap.suggested_patient_id ?? null,
    moduleTag: 'clinical',
  }).catch(() => ({ lexiconPrompt: '', promptContext: '' }));
  const brainBlock = brainSystemBlock(brain);

  const proposal = await callLovable(
    [
      { role: 'system', content: brainBlock ? `${SYSTEM}\n\n${brainBlock}` : SYSTEM },
      { role: 'user', content: userPrompt },
    ],
    userId,
  );


  return { capture_id: data.capture_id, proposal };
}
