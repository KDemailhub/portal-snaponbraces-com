import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export interface ParseDocumentInput {
  fileUrl: string;
  context?: string;
}

export function validateParseDocument(data: unknown): ParseDocumentInput {
  const d = data as { fileUrl?: unknown; context?: unknown } | null;
  if (!d || typeof d.fileUrl !== 'string' || !d.fileUrl) throw new Error('fileUrl is required');
  return { fileUrl: d.fileUrl, context: typeof d.context === 'string' ? d.context : undefined };
}

export async function handleParseDocument(
  data: ParseDocumentInput,
  userId: string,
): Promise<{ success: boolean; data: JsonValue }> {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const lovableApiKey = process.env['LOVABLE_API_KEY'];
  if (!lovableApiKey) throw new Error('LOVABLE_API_KEY not configured');

  const { fileUrl, context } = data;
  const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|tiff)(\?|$)/i.test(fileUrl);

  const prompt = `You are analyzing a dental/orthodontic clinical document.
${context ? `Context: ${context}` : ''}

Extract and return a JSON object with these fields:
- "extracted_text": Full text content from the document
- "instructions": A concise summary of clinical instructions found
- "tooth_numbers": Array of tooth numbers mentioned (FDI notation)
- "clinical_notes": Key clinical observations
- "category": One of: "prescription", "impression", "radiograph", "photograph", "lab_instructions", "report", "other"

Return ONLY valid JSON, no markdown.`;

  const model = pickModel('parser');
  const aiResponse = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lovableApiKey}` },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'user',
          content: isImage
            ? [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: fileUrl } },
              ]
            : [{ type: 'text', text: `${prompt}\n\nDocument URL: ${fileUrl}\nPlease analyze this document.` }],
        },
      ],
      max_tokens: 2000,
    }),
  });

  if (!aiResponse.ok) {
    const errText = await aiResponse.text();
    console.error('AI API error:', errText);
    throw new Error('AI processing failed');
  }

  const aiData = await aiResponse.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'parse-document', model, responseJson: aiData });
  const content = aiData.choices?.[0]?.message?.content || '';

  let parsed: JsonValue = {};
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) parsed = JSON.parse(jsonMatch[0]) as unknown as JsonValue;
  } catch {
    parsed = { extracted_text: content, instructions: '', tooth_numbers: [], clinical_notes: '', category: 'other' };
  }

  return { success: true, data: parsed };
}
