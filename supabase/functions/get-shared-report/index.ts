import { createClient } from "https://esm.sh/@supabase/supabase-js@2.100.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MEDIA_SECTION_TYPES = new Set(["image", "video", "audio"]);

/**
 * Resolve media URL for a section using strict metadata-first approach:
 * 1. Use file_url if it's a valid permanent URL
 * 2. Use data_json.storage_path to rebuild the public URL
 * 3. Legacy fallback: scan storage by sort_order (narrow, last resort)
 */
function resolveMediaUrlFromSection(
  supabase: any,
  section: { section_type: string; file_url?: string | null; data_json?: any; sort_order: number },
): string | null {
  // 1. Valid permanent URL already present
  if (
    section.file_url &&
    !section.file_url.startsWith("blob:") &&
    /^https?:\/\//i.test(section.file_url)
  ) {
    return section.file_url;
  }

  // 2. Rebuild from stored storage_path
  const storagePath = section.data_json?.storage_path;
  if (storagePath && typeof storagePath === "string") {
    const { data } = supabase.storage.from("case-files").getPublicUrl(storagePath);
    return data?.publicUrl || null;
  }

  return null;
}

/**
 * Legacy fallback: scan storage folders to find media files.
 * Only used for sections that have NO storage_path and NO valid file_url.
 * This is a narrow compatibility path for old data.
 */
async function legacyResolveMediaUrls(
  supabase: any,
  sections: any[],
  getPlanId: (section: any) => string | undefined,
): Promise<any[]> {
  // Collect sections that still need resolution
  const needsResolution = sections.filter(
    (s) =>
      MEDIA_SECTION_TYPES.has(s.section_type) &&
      !s._resolved &&
      (!s.file_url || s.file_url.startsWith("blob:") || !/^https?:\/\//i.test(s.file_url)),
  );

  if (needsResolution.length === 0) return sections;

  // Get unique plan IDs for unresolved sections
  const planIds = [...new Set(needsResolution.map((s) => getPlanId(s)).filter(Boolean))] as string[];
  if (planIds.length === 0) return sections;

  // List root folders once
  const { data: rootData } = await supabase.storage.from("case-files").list("", { limit: 1000 });
  const rootFolders = (rootData || [])
    .map((entry: any) => entry.name)
    .filter((name: string) => !!name && !name.includes("."));

  const mediaMaps = new Map<string, Map<string, string>>();

  for (const planId of planIds) {
    const mediaMap = new Map<string, string>();
    for (const rootFolder of rootFolders) {
      const basePath = `${rootFolder}/${planId}`;
      const { data: files } = await supabase.storage.from("case-files").list(basePath, { limit: 100 });
      if (!files?.length) continue;

      for (const file of files) {
        const match = file.name.match(/^(image|video|audio)_(\d+)\./i);
        if (!match) continue;
        const [, type, sortOrder] = match;
        const { data: urlData } = supabase.storage.from("case-files").getPublicUrl(`${basePath}/${file.name}`);
        mediaMap.set(`${type.toLowerCase()}:${sortOrder}`, urlData.publicUrl);
      }

      if (mediaMap.size > 0) break;
    }
    mediaMaps.set(planId, mediaMap);
  }

  return sections.map((section) => {
    if (section._resolved) return section;
    if (!MEDIA_SECTION_TYPES.has(section.section_type)) return section;
    if (section.file_url && !section.file_url.startsWith("blob:") && /^https?:\/\//i.test(section.file_url)) return section;

    const planId = getPlanId(section);
    if (!planId) return section;

    const resolvedUrl = mediaMaps.get(planId)?.get(`${section.section_type}:${section.sort_order}`);
    return resolvedUrl ? { ...section, file_url: resolvedUrl } : section;
  });
}

/**
 * Primary resolution: use metadata-first approach for all sections.
 * Falls back to legacy scanning only for sections without storage_path.
 */
async function resolveSectionMediaUrls(
  supabase: any,
  sections: any[],
  getPlanId: (section: any) => string | undefined,
) {
  // First pass: resolve from metadata
  const resolved = sections.map((section) => {
    if (!MEDIA_SECTION_TYPES.has(section.section_type)) return section;

    const url = resolveMediaUrlFromSection(supabase, section);
    if (url) {
      return { ...section, file_url: url, _resolved: true };
    }
    return section;
  });

  // Second pass: legacy fallback for any still-unresolved sections
  const finalSections = await legacyResolveMediaUrls(supabase, resolved, getPlanId);

  // Clean up internal flag
  return finalSections.map((s: any) => {
    const { _resolved, ...rest } = s;
    return rest;
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const token = url.searchParams.get("token");
    const type = url.searchParams.get("type"); // 'journey' or 'report'

    if (!token || !type) {
      return new Response(JSON.stringify({ error: "Missing token or type" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    if (type === "report") {
      const { data: plan, error: planErr } = await supabase
        .from("treatment_plans")
        .select("*")
        .eq("share_token", token)
        .eq("status", "published")
        .single();

      if (planErr || !plan) {
        return new Response(JSON.stringify({ error: "Report not found or not published." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const [{ data: sections }, { data: remarks }] = await Promise.all([
        supabase.from("plan_sections").select("section_type, data_json, caption, file_url, sort_order").eq("plan_id", plan.id).order("sort_order"),
        supabase.from("plan_remarks").select("remark_text, created_at, user_id").eq("plan_id", plan.id).order("created_at", { ascending: false }),
      ]);

      const resolvedSections = await resolveSectionMediaUrls(
        supabase,
        sections || [],
        () => plan.id,
      );

      return new Response(JSON.stringify({
        plan: { plan_name: plan.plan_name, plan_date: plan.plan_date, notes: plan.notes },
        sections: resolvedSections,
        remarks: (remarks || []).map((r: any) => ({ remark_text: r.remark_text, created_at: r.created_at })),
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (type === "phase") {
      const { data: phase, error: phErr } = await supabase
        .from("phases")
        .select("id, phase_name, phase_order, patient_id")
        .eq("share_token", token)
        .single();

      if (phErr || !phase) {
        return new Response(JSON.stringify({ error: "Phase not found." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: patient } = await supabase
        .from("patients")
        .select("patient_name, patient_id_label")
        .eq("id", phase.patient_id)
        .single();

      const { data: planData } = await supabase
        .from("treatment_plans")
        .select("id, phase_id, plan_name, plan_date, notes, status")
        .eq("phase_id", phase.id)
        .order("sort_order");
      const plans = planData || [];

      let sections: any[] = [];
      let remarks: any[] = [];
      if (plans.length > 0) {
        const planIds = plans.map((p: any) => p.id);
        const [{ data: secData }, { data: remData }] = await Promise.all([
          supabase.from("plan_sections").select("plan_id, section_type, data_json, file_url, caption, sort_order").in("plan_id", planIds).order("sort_order"),
          supabase.from("plan_remarks").select("plan_id, remark_text, created_at").in("plan_id", planIds).order("created_at"),
        ]);
        sections = await resolveSectionMediaUrls(supabase, secData || [], (s: any) => s.plan_id);
        remarks = remData || [];
      }

      return new Response(JSON.stringify({
        patient: patient ? { patient_name: patient.patient_name, patient_id_label: patient.patient_id_label } : { patient_name: "Patient", patient_id_label: null },
        phases: [{ id: phase.id, phase_name: phase.phase_name, phase_order: phase.phase_order }],
        plans,
        sections,
        remarks,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (type === "journey") {
      const { data: patient, error: pErr } = await supabase
        .from("patients")
        .select("patient_name, patient_id_label")
        .eq("share_token", token)
        .single();

      if (pErr || !patient) {
        return new Response(JSON.stringify({ error: "Patient journey not found." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: patientFull } = await supabase
        .from("patients")
        .select("id")
        .eq("share_token", token)
        .single();

      const patientId = patientFull!.id;

      const { data: phases } = await supabase
        .from("phases")
        .select("id, phase_name, phase_order")
        .eq("patient_id", patientId)
        .order("phase_order");

      let plans: any[] = [];
      let sections: any[] = [];
      let remarks: any[] = [];

      if (phases && phases.length > 0) {
        const phaseIds = phases.map((p: any) => p.id);
        const { data: planData } = await supabase
          .from("treatment_plans")
          .select("id, phase_id, plan_name, plan_date, notes, status")
          .in("phase_id", phaseIds)
          .order("sort_order");
        plans = planData || [];

        if (plans.length > 0) {
          const planIds = plans.map((p: any) => p.id);
          const [{ data: secData }, { data: remData }] = await Promise.all([
            supabase.from("plan_sections").select("plan_id, section_type, data_json, file_url, caption, sort_order").in("plan_id", planIds).order("sort_order"),
            supabase.from("plan_remarks").select("plan_id, remark_text, created_at").in("plan_id", planIds).order("created_at"),
          ]);
          sections = await resolveSectionMediaUrls(
            supabase,
            secData || [],
            (section: any) => section.plan_id,
          );
          remarks = remData || [];
        }
      }

      return new Response(JSON.stringify({
        patient: { patient_name: patient.patient_name, patient_id_label: patient.patient_id_label },
        phases: phases || [],
        plans,
        sections,
        remarks,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Invalid type" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
