import { createClient } from 'npm:@supabase/supabase-js@2';
import { callAi, aiErrorResponse } from '../_shared/ai-gateway.ts';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { subjective, objective, assessment, plan_text, transcription } = await req.json();

    // Resolve user for per-user cap accounting.
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const adminClient = createClient(supabaseUrl, serviceKey);
    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: userData } = await userClient.auth.getUser();
    const userId = userData?.user?.id ?? null;

    const inputText = transcription || [
      subjective && `Subjective: ${subjective}`,
      objective && `Objective: ${objective}`,
      assessment && `Assessment: ${assessment}`,
      plan_text && `Plan: ${plan_text}`,
    ].filter(Boolean).join("\n");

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
      adminClient, userId,
      functionName: 'ai-clinical-notes',
      intent: 'clinical',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: inputText },
      ],
    });

    if (!result.ok) return aiErrorResponse(result, corsHeaders);
    const content = result.content;

    // Parse JSON from content (strip markdown fences if present)
    let parsed;
    try {
      const cleaned = content.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = { assessment: content, plan_text: "", icd10_codes: [] };
    }

    // Normalize icd10_codes to plain string array
    if (Array.isArray(parsed.icd10_codes)) {
      parsed.icd10_codes = parsed.icd10_codes.map((c: any) =>
        typeof c === "object" && c !== null ? c.code || "" : String(c)
      ).filter(Boolean);
    }

    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("ai-clinical-notes error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
