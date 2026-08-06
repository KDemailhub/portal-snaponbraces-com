import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';

const INTENTS = [
  'add_patient', 'log_finding', 'check_schedule', 'create_invoice', 'update_job_status',
  'asset_check', 'capacity_view', 'brain_query', 'open_module', 'open_graph', 'view_full',
  'start_aligner_treatment', 'aligner_progress', 'aligner_manage', 'report_build', 'unknown',
] as const;

const REPORT_SCHEMA = `
- invoices: cols [display_id, patient_name, amount_usd, balance_due, status, created_at, due_date, currency_local]; group_by [status, currency_local, patient_name]; date_field=created_at
- expenses: cols [vendor_name, category, amount, currency, created_at, is_billable]; group_by [vendor_name, category, currency]; date_field=created_at
- patients: cols [patient_name, patient_age, patient_sex, clinic_name, doctor_name, country, created_at]; group_by [clinic_name, doctor_name, patient_sex, country]; date_field=created_at
- production_jobs: cols [display_id, job_type, status, priority, arch, current_stage, created_at, expected_ship_date]; group_by [status, priority, job_type, current_stage, arch]; date_field=created_at
- appointments: cols [appointment_date, start_time, status, type, provider_name, duration_minutes]; group_by [status, type, provider_name]; date_field=appointment_date
`.trim();

export interface ClassifyIntentInput {
  utterance: string;
  role?: string;
  report_mode?: boolean;
}

export function validateClassifyIntent(data: unknown): ClassifyIntentInput {
  const d = data as { utterance?: unknown; role?: unknown; report_mode?: unknown } | null;
  if (!d || typeof d.utterance !== 'string' || !d.utterance) throw new Error('utterance required');
  return {
    utterance: d.utterance,
    role: typeof d.role === 'string' ? d.role : undefined,
    report_mode: !!d.report_mode,
  };
}

export async function handleClassifyIntent(data: ClassifyIntentInput, userId: string) {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY not configured');

  const { utterance, role, report_mode } = data;

  const baseSystem = `You are an intent classifier for a dental/clinical workspace.
The user's role is: ${role || 'unknown'}.
Classify the utterance into one of: ${INTENTS.join(', ')}.
For "start aligner treatment for X with N aligners every D days", use intent=start_aligner_treatment with entities {patient_name, total_aligners, days_per_aligner, arch?, start_date?}.
For analytics/report questions ("revenue by clinic", "top vendors last month") use intent=report_build with entities.spec matching the SCHEMA below — ONLY use listed entity/column names; never invent columns.
Extract entities (patient_name, tooth_numbers, date, amount, job_id, total_aligners, days_per_aligner, arch, etc.).
List any missing required fields for that intent. Return confidence 0-1.

REPORT SCHEMA (allowlist — required for report_build):
${REPORT_SCHEMA}`;

  const systemPrompt = report_mode
    ? `${baseSystem}\n\nReport mode: ALWAYS return intent=report_build with a complete entities.spec {entity, title, columns, group_by?, aggregate?, aggregate_field?, date_from?, date_to?, filters?, chart, limit}.`
    : baseSystem;

  const model = pickModel('classify');
  const resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: utterance },
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: 'classify',
            description: 'Return classified intent with entities and confidence.',
            parameters: {
              type: 'object',
              properties: {
                intent: { type: 'string', enum: [...INTENTS] },
                role_context: { type: 'string' },
                entities: { type: 'object', additionalProperties: true },
                missing_fields: { type: 'array', items: { type: 'string' } },
                confidence: { type: 'number' },
                conflict_hint: { type: 'string' },
              },
              required: ['intent', 'entities', 'missing_fields', 'confidence'],
              additionalProperties: false,
            },
          },
        },
      ],
      tool_choice: { type: 'function', function: { name: 'classify' } },
    }),
  });

  if (resp.status === 429) throw new Error('Rate limit. Try again shortly.');
  if (resp.status === 402) throw new Error('AI credits exhausted.');
  if (!resp.ok) {
    const t = await resp.text();
    console.error('AI gateway error:', resp.status, t);
    throw new Error('Gateway error');
  }

  const respData = await resp.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'classify-intent', model, responseJson: respData });
  const toolCall = respData.choices?.[0]?.message?.tool_calls?.[0];
  const args = toolCall?.function?.arguments;
  const parsed = args ? JSON.parse(args) : { intent: 'unknown', entities: {}, missing_fields: [], confidence: 0 };
  return parsed;
}
