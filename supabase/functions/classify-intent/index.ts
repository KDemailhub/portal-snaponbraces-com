/**
 * classify-intent — Fluidic Command Hub intent classifier.
 * Uses Lovable AI Gateway (gemini-2.5-flash) with tool-calling for structured output.
 * Cost-controlled: Flash model only, single request, no streaming.
 */
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2.95.0/cors";

const INTENTS = [
  "add_patient",
  "log_finding",
  "check_schedule",
  "create_invoice",
  "update_job_status",
  "asset_check",
  "capacity_view",
  "brain_query",
  "open_module",
  "view_full",
  "start_aligner_treatment",
  "aligner_progress",
  "unknown",
] as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { utterance, role } = await req.json();
    if (!utterance || typeof utterance !== "string") {
      return new Response(JSON.stringify({ error: "utterance required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const systemPrompt = `You are an intent classifier for a dental/clinical workspace.
The user's role is: ${role || "unknown"}.
Classify the utterance into one of: ${INTENTS.join(", ")}.
For "start aligner treatment for X with N aligners every D days", use intent=start_aligner_treatment with entities {patient_name, total_aligners, days_per_aligner, arch?, start_date?}.
Extract entities (patient_name, tooth_numbers, date, amount, job_id, total_aligners, days_per_aligner, arch, etc.).
List any missing required fields for that intent. Return confidence 0-1.`;

    const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: utterance },
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "classify",
              description: "Return classified intent with entities and confidence.",
              parameters: {
                type: "object",
                properties: {
                  intent: { type: "string", enum: [...INTENTS] },
                  role_context: { type: "string" },
                  entities: {
                    type: "object",
                    additionalProperties: true,
                  },
                  missing_fields: { type: "array", items: { type: "string" } },
                  confidence: { type: "number" },
                  conflict_hint: { type: "string" },
                },
                required: ["intent", "entities", "missing_fields", "confidence"],
                additionalProperties: false,
              },
            },
          },
        ],
        tool_choice: { type: "function", function: { name: "classify" } },
      }),
    });

    if (resp.status === 429) {
      return new Response(JSON.stringify({ error: "Rate limit. Try again shortly." }), {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (resp.status === 402) {
      return new Response(JSON.stringify({ error: "AI credits exhausted." }), {
        status: 402,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!resp.ok) {
      const t = await resp.text();
      console.error("AI gateway error:", resp.status, t);
      return new Response(JSON.stringify({ error: "Gateway error" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await resp.json();
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    const args = toolCall?.function?.arguments;
    const parsed = args ? JSON.parse(args) : { intent: "unknown", entities: {}, missing_fields: [], confidence: 0 };

    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("classify-intent error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
