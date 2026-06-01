/**
 * ai-capture-review — Snap Capture AI Co-Pilot.
 *
 * Reads a quick_captures row (+ attachments) and asks Lovable AI (gemini-3-flash-preview)
 * to propose structured destinations the clinician can confirm: findings, plan
 * suggestions, procedures, asset tags, event note, appointment, invoice draft,
 * and an optional knowledge-base candidate.
 *
 * Returns ONLY suggestions — no DB writes. The client renders a confirm-diff
 * dialog and the existing AttachToDialog writers commit per checkbox.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { preCheckCap, recordUsage, pickModel } from '../_shared/ai-gateway.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const SYSTEM = `You are a dental clinic AI co-pilot. Convert a single capture (text + media metadata) into structured suggestions a clinician will confirm before writing.
Be conservative: only emit a section if you have real evidence. Use FDI tooth notation when you list teeth. Currency is INR. Dates ISO 8601.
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
async function callLovable(messages: any[], adminClient: any, userId: string | null): Promise<any> {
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
  if (res.status === 429) throw new Response(JSON.stringify({ error: 'Rate limited, try again shortly.' }), { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (res.status === 402) throw new Response(JSON.stringify({ error: 'AI credits exhausted. Top up in Lovable workspace.' }), { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (!res.ok) {
    const t = await res.text();
    throw new Response(JSON.stringify({ error: `AI gateway ${res.status}: ${t.slice(0, 200)}` }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
  const data = await res.json();
  recordUsage(adminClient, { userId, functionName: 'ai-capture-review', model: MODEL, responseJson: data });
  const tc = data.choices?.[0]?.message?.tool_calls?.[0];
  if (!tc?.function?.arguments) throw new Response(JSON.stringify({ error: 'No structured output' }), { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  try { return JSON.parse(tc.function.arguments); } catch { throw new Response(JSON.stringify({ error: 'Bad JSON from model' }), { status: 502, headers: corsHeaders }); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    const userClient = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: userRes } = await userClient.auth.getUser();
    if (!userRes.user) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    const body = await req.json().catch(() => ({}));
    const captureId: string | undefined = body.capture_id;
    if (!captureId) return new Response(JSON.stringify({ error: 'capture_id required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const capped = await preCheckCap(admin, userRes.user.id, corsHeaders);
    if (capped) return capped;
    const { data: cap, error: capErr } = await admin
      .from('quick_captures')
      .select('id, body_text, teeth, labels, suggested_patient_id, captured_at, event_name, quick_capture_attachments(file_url, file_name, file_type)')
      .eq('id', captureId)
      .eq('user_id', userRes.user.id)
      .maybeSingle();
    if (capErr || !cap) return new Response(JSON.stringify({ error: 'capture not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    // Light, non-PHI patient context
    let patientCtx: any = null;
    if (cap.suggested_patient_id) {
      const { data: p } = await admin.from('patients').select('age, sex, chief_complaint').eq('id', cap.suggested_patient_id).maybeSingle();
      patientCtx = p ?? null;
    }

    const teethList = Array.isArray(cap.teeth) ? (cap.teeth as any[]).flatMap((t) => t?.teeth ?? []) : [];
    const atts = (cap.quick_capture_attachments ?? []) as any[];
    const attSummary = atts.map((a) => `- ${a.file_name ?? 'file'} (${a.file_type ?? 'unknown'})`).join('\n') || '(none)';

    const userPrompt = [
      `Capture text: ${cap.body_text ?? '(empty)'}`,
      `Labels: ${(cap.labels ?? []).join(', ') || '(none)'}`,
      `Teeth: ${teethList.join(', ') || '(none)'}`,
      `Event name: ${cap.event_name ?? '(none)'}`,
      `Captured at: ${cap.captured_at ?? '(unspecified)'}`,
      `Attachments:\n${attSummary}`,
      patientCtx ? `Patient context (no name): age=${patientCtx.age ?? '?'} sex=${patientCtx.sex ?? '?'} chief_complaint=${patientCtx.chief_complaint ?? '?'}` : 'Patient: not yet linked',
      '',
      'Propose destinations now.',
    ].join('\n');

    const proposal = await callLovable([
      { role: 'system', content: SYSTEM },
      { role: 'user', content: userPrompt },
    ], admin, userRes.user.id);

    return new Response(JSON.stringify({ capture_id: captureId, proposal }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    if (e instanceof Response) return e;
    console.error('ai-capture-review error', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
