import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";
import { preCheckCap, recordUsage, pickModel } from "../_shared/ai-gateway.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const CLINICAL_TOOL = {
  type: "function" as const,
  function: {
    name: "extract_clinical",
    description: "Extract clinical findings, plan, and procedures",
    parameters: {
      type: "object",
      properties: {
        findings: {
          type: "array",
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
          properties: {
            subjective: { type: "string" },
            objective: { type: "string" },
            assessment: { type: "string" },
            plan_text: { type: "string" },
          },
        },
        tooth_chart: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tooth: { type: "string" },
              condition: { type: "string" },
              surfaces: { type: "array", items: { type: "string", enum: ["M", "O", "D", "B", "L", "I"] } },
              note: { type: "string" },
            },
            required: ["tooth", "condition"],
          },
        },
        plan_name: { type: "string" },
        procedures: {
          type: "array",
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
          properties: {
            current_step: { type: "number" },
            next_step: { type: "number" },
            tracking: { type: "string", enum: ["on_track", "off_track", "behind", "ahead"] },
            issues: { type: "array", items: { type: "string" } },
            next_change_date: { type: "string" },
          },
        },
        summary: { type: "string" },
        transcript_excerpt: { type: "string" },
      },
      additionalProperties: false,
    },
  },
};

const EXECUTION_TOOL = {
  type: "function" as const,
  function: {
    name: "extract_execution",
    description: "Extract procedure execution updates from a clinician's spoken note during/after treatment",
    parameters: {
      type: "object",
      properties: {
        updates: {
          type: "array",
          items: {
            type: "object",
            properties: {
              match: { type: "string", description: "Procedure name as best matched from the known list" },
              status: { type: "string", enum: ["in_progress", "completed"] },
              completed_teeth: { type: "array", items: { type: "string" } },
              materials_used: { type: "array", items: { type: "string" } },
              notes: { type: "string" },
            },
            required: ["match"],
          },
        },
        summary: { type: "string" },
      },
      additionalProperties: false,
    },
  },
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

    const { transcript, known_procedures, mode, ledger_context, existing_procedures } = await req.json();
    if (!transcript || typeof transcript !== "string") {
      return new Response(JSON.stringify({ error: "transcript required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const knownProcs: string[] = Array.isArray(known_procedures) ? known_procedures : [];
    const isExecution = mode === "execution";
    const isUnified = mode === "unified";

    // Unified mode = clinical tool + an `execution` sub-object on the same payload.
    const UNIFIED_TOOL = (() => {
      const base = JSON.parse(JSON.stringify(CLINICAL_TOOL));
      base.function.name = "extract_unified";
      base.function.description = "Extract findings, plan, chart AND execution updates against existing procedures";
      base.function.parameters.properties.execution = {
        type: "object",
        properties: {
          updates: EXECUTION_TOOL.function.parameters.properties.updates,
        },
      };
      return base;
    })();

    const tool = isUnified ? UNIFIED_TOOL : isExecution ? EXECUTION_TOOL : CLINICAL_TOOL;

    const existingProcsBlob = Array.isArray(existing_procedures) && existing_procedures.length
      ? `\nExisting procedure_records on this patient (match against these for the execution.updates list):\n${existing_procedures.map((p: { name: string; status: string; teeth?: string[] }) => `- ${p.name} [${p.status}]${p.teeth?.length ? ` teeth ${p.teeth.join(',')}` : ''}`).join('\n')}`
      : '';

    const systemPrompt = isExecution
      ? `You extract procedure-execution updates from a clinician's spoken note.
Match each spoken procedure to one item in the known list when possible.
Tooth numbers must use FDI notation. Be conservative — leave fields empty if unsure.
Known procedures (current plan / records): ${knownProcs.join(", ") || "(none provided)"}.
Return ONLY via the tool call.`
      : isUnified
      ? `You extract structured dental clinical workflow data from a clinician's spoken note.
Tooth numbers must use FDI notation.
If the clinician describes findings or treatment intent → fill findings/plan/tooth_chart/procedures.
If the clinician describes work done DURING/AFTER a procedure (e.g. "16 composite done", "28 extracted today") → also populate execution.updates, matching against the existing procedure list below. Set status to 'in_progress' or 'completed'. Be conservative — only include execution updates that clearly map to an existing procedure.
${knownProcs.length ? `Known fee items: ${knownProcs.join(", ")}.` : ''}${existingProcsBlob}
Return ONLY via the tool call.`
      : `You extract structured dental clinical workflow data from a clinician's spoken note.
Tooth numbers must use FDI notation (e.g. 16, 26, 36, 46 for first molars; 11-18 upper right; 21-28 upper left; 31-38 lower left; 41-48 lower right; deciduous 51-85).
Severity: mild | moderate | severe. Be conservative — leave fields empty if unsure.
${knownProcs.length ? `Known procedures in this clinic: ${knownProcs.join(", ")}. Match best ones if mentioned.` : ""}
Return ONLY via the tool call.`;

    const userMsg = ledger_context
      ? `Patient's recent ledger (last 30d, for context only — do NOT echo back):\n${ledger_context}\n\nTranscript:\n${transcript}`
      : `Transcript:\n${transcript}`;

    const model = pickModel("clinical");
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userMsg },
        ],
        tools: [tool],
        tool_choice: { type: "function", function: { name: tool.function.name } },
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
    recordUsage(admin, { userId, functionName: "extract-clinical-from-voice", model, responseJson: data });
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    let extracted: Record<string, unknown> = {};
    if (toolCall?.function?.arguments) {
      try { extracted = JSON.parse(toolCall.function.arguments); } catch { extracted = {}; }
    }

    return new Response(JSON.stringify({ extracted, mode: isUnified ? "unified" : isExecution ? "execution" : "clinical" }), {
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
