
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { transcript, known_procedures } = await req.json();
    if (!transcript || typeof transcript !== "string") {
      return new Response(JSON.stringify({ error: "transcript required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const knownProcs: string[] = Array.isArray(known_procedures) ? known_procedures : [];

    const systemPrompt = `You extract structured dental clinical workflow data from a clinician's spoken note.
Tooth numbers must use FDI notation (e.g. 16, 26, 36, 46 for first molars; 11-18 upper right; 21-28 upper left; 31-38 lower left; 41-48 lower right; deciduous 51-85).
Severity: mild | moderate | severe. Be conservative — leave fields empty if unsure.
${knownProcs.length ? `Known procedures in this clinic: ${knownProcs.join(", ")}. Match best ones if mentioned.` : ""}
Return ONLY via the tool call.`;

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Transcript:\n${transcript}` },
        ],
        tools: [{
          type: "function",
          function: {
            name: "extract_clinical",
            description: "Extract clinical findings, plan, and procedures",
            parameters: {
              type: "object",
              properties: {
                findings: {
                  type: "array",
                  description: "Clinical findings/diagnoses observed",
                  items: {
                    type: "object",
                    properties: {
                      tooth_numbers: { type: "array", items: { type: "string" } },
                      description: { type: "string" },
                      icd10_codes: { type: "array", items: { type: "string" } },
                      severity: { type: "string", enum: ["mild", "moderate", "severe"] },
                    },
                    required: ["description"],
                  },
                },
                soap: {
                  type: "object",
                  description: "SOAP note structured fields extracted from the dictation",
                  properties: {
                    subjective: { type: "string" },
                    objective: { type: "string" },
                    assessment: { type: "string" },
                    plan_text: { type: "string" },
                  },
                },
                tooth_chart: {
                  type: "array",
                  description: "Per-tooth findings in FDI notation, useful for auto-painting the chart",
                  items: {
                    type: "object",
                    properties: {
                      tooth: { type: "string", description: "FDI tooth number" },
                      condition: { type: "string", description: "caries, missing, restored, mobility, etc" },
                      surfaces: { type: "array", items: { type: "string", enum: ["M", "O", "D", "B", "L", "I"] } },
                      note: { type: "string" },
                    },
                    required: ["tooth", "condition"],
                  },
                },
                plan_name: { type: "string", description: "Suggested plan option name (e.g. 'Conservative', 'Restorative')" },
                procedures: {
                  type: "array",
                  description: "Suggested procedures",
                  items: {
                    type: "object",
                    properties: {
                      procedure_name: { type: "string" },
                      tooth_numbers: { type: "array", items: { type: "string" } },
                      fee: { type: "number" },
                      units: { type: "number" },
                    },
                    required: ["procedure_name"],
                  },
                },
                aligner_reconciliation: {
                  type: "object",
                  description: "Aligner check-in / reconciliation details mentioned during the dictation",
                  properties: {
                    current_step: { type: "number" },
                    next_step: { type: "number" },
                    tracking: { type: "string", enum: ["on_track", "off_track", "behind", "ahead"] },
                    issues: { type: "array", items: { type: "string" } },
                    next_change_date: { type: "string", description: "ISO date YYYY-MM-DD" },
                  },
                },
                summary: { type: "string", description: "One-line clinician summary" },
                transcript_excerpt: { type: "string", description: "Verbatim short excerpt cited as evidence" },
              },
              additionalProperties: false,
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "extract_clinical" } },
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limited" }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted" }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      throw new Error(`AI gateway error ${response.status}`);
    }

    const data = await response.json();
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    let extracted: Record<string, unknown> = {};
    if (toolCall?.function?.arguments) {
      try { extracted = JSON.parse(toolCall.function.arguments); } catch { extracted = {}; }
    }

    return new Response(JSON.stringify({ extracted }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("extract-clinical-from-voice error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
