import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { subjective, objective, assessment, plan_text, transcription } = await req.json();
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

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

Only include subjective/objective if processing a raw transcription. For structured input, focus on assessment, plan_text, and icd10_codes.`;

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: inputText },
        ],
        tools: [{
          type: "function",
          function: {
            name: "clinical_analysis",
            description: "Return structured clinical analysis with ICD-10 codes",
            parameters: {
              type: "object",
              properties: {
                subjective: { type: "string", description: "Subjective findings" },
                objective: { type: "string", description: "Objective findings" },
                assessment: { type: "string", description: "Clinical assessment/diagnosis" },
                plan_text: { type: "string", description: "Treatment plan" },
                icd10_codes: { type: "array", items: { type: "string" }, description: "ICD-10 codes" },
              },
              required: ["assessment", "plan_text", "icd10_codes"],
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "clinical_analysis" } },
      }),
    });

    if (!response.ok) {
      const status = response.status;
      if (status === 429) {
        return new Response(JSON.stringify({ error: "Rate limited. Please try again later." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (status === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      throw new Error(`AI gateway error: ${status}`);
    }

    const result = await response.json();
    const toolCall = result.choices?.[0]?.message?.tool_calls?.[0];
    if (toolCall?.function?.arguments) {
      const parsed = JSON.parse(toolCall.function.arguments);
      return new Response(JSON.stringify(parsed), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fallback: try to parse from content
    const content = result.choices?.[0]?.message?.content || "";
    return new Response(JSON.stringify({ assessment: content, plan_text: "", icd10_codes: [] }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("ai-clinical-notes error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
