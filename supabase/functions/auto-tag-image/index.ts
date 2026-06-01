import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";
import { preCheckCap, recordUsage, pickModel } from "../_shared/ai-gateway.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ALLOWED_TAGS = [
  "Intraoral Frontal", "Right Buccal", "Left Buccal", "Upper Occlusal", "Lower Occlusal",
  "Extraoral Frontal", "Extraoral Lateral", "Extraoral Oblique", "Smiling",
  "3D Upper", "3D Lower", "3D Bite",
  "Panoramic", "Cephalometric", "CBCT", "Periapical",
  "Document", "Report", "Consent Form", "Other",
];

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

    const { image_url, image_base64, mime_type } = await req.json();
    if (!image_url && !image_base64) {
      return new Response(JSON.stringify({ error: "image_url or image_base64 required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const imageContent = image_base64
      ? { type: "image_url", image_url: { url: `data:${mime_type || "image/jpeg"};base64,${image_base64}` } }
      : { type: "image_url", image_url: { url: image_url } };

    const model = pickModel("image");
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: `You classify dental/orthodontic clinical media. Choose the SINGLE best matching tag from the allowed list. If unsure, choose "Other".`,
          },
          {
            role: "user",
            content: [
              imageContent,
              { type: "text", text: `Allowed tags: ${ALLOWED_TAGS.join(", ")}.\nReturn the best matching tag via the tool.` },
            ],
          },
        ],
        tools: [{
          type: "function",
          function: {
            name: "tag_image",
            description: "Pick best clinical tag",
            parameters: {
              type: "object",
              properties: { tag: { type: "string", enum: ALLOWED_TAGS } },
              required: ["tag"],
              additionalProperties: false,
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "tag_image" } },
      }),
    });

    if (!response.ok) {
      if (response.status === 429) return new Response(JSON.stringify({ error: "Rate limited" }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (response.status === 402) return new Response(JSON.stringify({ error: "AI credits exhausted" }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      throw new Error(`AI gateway error ${response.status}`);
    }

    const data = await response.json();
    recordUsage(admin, { userId, functionName: "auto-tag-image", model, responseJson: data });
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    let tag = "Other";
    if (toolCall?.function?.arguments) {
      try {
        const parsed = JSON.parse(toolCall.function.arguments);
        if (parsed.tag && ALLOWED_TAGS.includes(parsed.tag)) tag = parsed.tag;
      } catch { /* keep default */ }
    }

    return new Response(JSON.stringify({ tag }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("auto-tag-image error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
