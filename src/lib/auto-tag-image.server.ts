import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';

const ALLOWED_TAGS = [
  'Intraoral Frontal', 'Right Buccal', 'Left Buccal', 'Upper Occlusal', 'Lower Occlusal',
  'Extraoral Frontal', 'Extraoral Lateral', 'Extraoral Oblique', 'Smiling',
  '3D Upper', '3D Lower', '3D Bite',
  'Panoramic', 'Cephalometric', 'CBCT', 'Periapical',
  'Document', 'Report', 'Consent Form', 'Other',
];

export interface AutoTagImageInput {
  image_url?: string;
  image_base64?: string;
  mime_type?: string;
}

export function validateAutoTagImage(data: unknown): AutoTagImageInput {
  const d = data as AutoTagImageInput | null;
  if (!d || (!d.image_url && !d.image_base64)) throw new Error('image_url or image_base64 required');
  return d;
}

export async function handleAutoTagImage(data: AutoTagImageInput, userId: string) {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY not configured');

  const imageContent = data.image_base64
    ? { type: 'image_url', image_url: { url: `data:${data.mime_type || 'image/jpeg'};base64,${data.image_base64}` } }
    : { type: 'image_url', image_url: { url: data.image_url } };

  const model = pickModel('image');
  const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: 'You classify dental/orthodontic clinical media. Choose the SINGLE best matching tag from the allowed list. If unsure, choose "Other".' },
        {
          role: 'user',
          content: [
            imageContent,
            { type: 'text', text: `Allowed tags: ${ALLOWED_TAGS.join(', ')}.\nReturn the best matching tag via the tool.` },
          ],
        },
      ],
      tools: [{
        type: 'function',
        function: {
          name: 'tag_image',
          description: 'Pick best clinical tag',
          parameters: {
            type: 'object',
            properties: { tag: { type: 'string', enum: ALLOWED_TAGS } },
            required: ['tag'],
            additionalProperties: false,
          },
        },
      }],
      tool_choice: { type: 'function', function: { name: 'tag_image' } },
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
  await recordUsage(supabaseAdmin, { userId, functionName: 'auto-tag-image', model, responseJson: respData });
  const toolCall = respData.choices?.[0]?.message?.tool_calls?.[0];
  let tag = 'Other';
  if (toolCall?.function?.arguments) {
    try {
      const parsed = JSON.parse(toolCall.function.arguments);
      if (parsed.tag && ALLOWED_TAGS.includes(parsed.tag)) tag = parsed.tag;
    } catch { /* keep default */ }
  }

  return { tag };
}
