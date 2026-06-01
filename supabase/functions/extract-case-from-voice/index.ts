import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";
import { preCheckCap, recordUsage, pickModel } from "../_shared/ai-gateway.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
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
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    const userRes = await admin.auth.getUser(auth.replace("Bearer ", ""));
    const userId = userRes.data.user?.id ?? null;
    const capped = await preCheckCap(admin, userId, corsHeaders);
    if (capped) return capped;

    const { transcript, request_type_options } = await req.json();
    if (!transcript || typeof transcript !== "string") {
      return new Response(JSON.stringify({ error: "transcript required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const knownTypes: string[] = Array.isArray(request_type_options) ? request_type_options : [];

    const systemPrompt = `You extract structured dental/orthodontic case briefing data from a doctor's spoken note.
Return ONLY via the tool call. Be conservative: leave fields empty if unsure.
${knownTypes.length ? `Known request types in this clinic: ${knownTypes.join(", ")}. Match best one if mentioned.` : ""}`;

    const model = pickModel("voice");
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Transcript:\n${transcript}` },
        ],
        tools: [{
          type: "function",
          function: {
            name: "extract_case",
            description: "Extract case briefing fields",
            parameters: {
              type: "object",
              properties: {
                patient_name: { type: "string" },
                patient_age: { type: "number" },
                patient_sex: { type: "string", enum: ["male", "female", "other", ""] },
                request_type: { type: "string" },
                chief_complaint: { type: "string" },
                notes: { type: "string" },
                clinic_name: { type: "string" },
                doctor_name: { type: "string" },
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      name: { type: "string" },
                      qty: { type: "number" },
                    },
                    required: ["name"],
                  },
                },
              },
              additionalProperties: false,
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "extract_case" } },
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
    recordUsage(admin, { userId, functionName: "extract-case-from-voice", model, responseJson: data });
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    let extracted: Record<string, unknown> = {};
    if (toolCall?.function?.arguments) {
      try { extracted = JSON.parse(toolCall.function.arguments); } catch { extracted = {}; }
    }

    return new Response(JSON.stringify({ extracted }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("extract-case-from-voice error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
