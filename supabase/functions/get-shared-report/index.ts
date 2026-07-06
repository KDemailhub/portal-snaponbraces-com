import { createClient } from "https://esm.sh/@supabase/supabase-js@2.100.1";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(ip + "|share-link-salt");
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

function isTokenLive(row: { share_token_revoked_at?: string | null; share_token_expires_at?: string | null }): boolean {
  if (row.share_token_revoked_at) return false;
  if (row.share_token_expires_at && new Date(row.share_token_expires_at) <= new Date()) return false;
  return true;
}

async function logShareView(
  supabase: any,
  req: Request,
  token: string,
  tokenType: string,
  patientId: string | null,
) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("cf-connecting-ip") || "unknown";
    const ua = req.headers.get("user-agent") || null;
    const ref = req.headers.get("referer") || null;
    const ipHash = await hashIp(ip);
    await supabase.from("share_link_views").insert({
      token, token_type: tokenType, patient_id: patientId, ip_hash: ipHash, user_agent: ua, referrer: ref,
    });
  } catch { /* swallow audit failures */ }
}

// Section types whose `file_url` points to a private storage object and
// therefore needs to be re-signed before being returned to anonymous share
// viewers. PDFs (model_analysis / pdf_doc) and HTML reports (cephalometric /
// html_doc) live in the same `case-files` bucket as media, so they go through
// the exact same signing path.
const MEDIA_SECTION_TYPES = new Set([
  "image", "video", "audio",
  "model_analysis", "cephalometric",
  "pdf_doc", "html_doc", "file", "form",
]);
const SHARE_URL_TTL = 60 * 60 * 6; // 6 h — long enough for a single share-link viewing session
const PUBLIC_PATH_RE = /\/object\/(?:public|sign)\/case-files\/([^?]+)/i;

function pathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) return url.replace(/^\/+/, "");
  const m = url.match(PUBLIC_PATH_RE);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

async function signPath(supabase: any, path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from("case-files").createSignedUrl(path, SHARE_URL_TTL);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

async function resolveMediaUrlFromSection(
  supabase: any,
  section: { section_type: string; file_url?: string | null; data_json?: any; sort_order: number },
  assetByMediaKey?: Map<string, string>,
): Promise<string | null> {
  // Prefer storage_path → fresh signed URL
  const storagePath = section.data_json?.storage_path || section.data_json?.value?.storage_path || section.data_json?.value?.path;
  if (storagePath && typeof storagePath === "string") {
    const signed = await signPath(supabase, storagePath);
    if (signed) return signed;
  }
  // Fallback to legacy file_url — extract path & sign
  const valueUrl = typeof section.data_json?.value === "string"
    ? section.data_json.value
    : section.data_json?.value?.file_url || section.data_json?.value?.url;
  const rawUrl = section.file_url || valueUrl;
  if (rawUrl && /^https?:\/\//i.test(rawUrl) && !rawUrl.startsWith("blob:")) {
    const path = pathFromUrl(rawUrl);
    if (path) {
      const signed = await signPath(supabase, path);
      if (signed) return signed;
    }
    // Already signed (has token)? pass through
    if (/[?&]token=/.test(rawUrl)) return rawUrl;
  }
  // Last-resort: look up via assets table by media_key
  const mediaKey = section.data_json?.media_key;
  if (mediaKey && typeof mediaKey === "string" && assetByMediaKey) {
    const assetUrl = assetByMediaKey.get(mediaKey);
    if (assetUrl) {
      const path = pathFromUrl(assetUrl);
      if (path) {
        const signed = await signPath(supabase, path);
        if (signed) return signed;
      }
      if (/[?&]token=/.test(assetUrl)) return assetUrl;
    }
  }
  return null;
}

async function legacyResolveMediaUrls(
  supabase: any,
  sections: any[],
  getPlanId: (section: any) => string | undefined,
): Promise<any[]> {
  const needsResolution = sections.filter(
    (s) =>
      MEDIA_SECTION_TYPES.has(s.section_type) &&
      !s._resolved &&
      (!s.file_url || s.file_url.startsWith("blob:") || !/^https?:\/\//i.test(s.file_url)),
  );
  if (needsResolution.length === 0) return sections;

  const planIds = [...new Set(needsResolution.map((s) => getPlanId(s)).filter(Boolean))] as string[];
  if (planIds.length === 0) return sections;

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
        const signed = await signPath(supabase, `${basePath}/${file.name}`);
        if (signed) mediaMap.set(`${type.toLowerCase()}:${sortOrder}`, signed);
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

async function resolveSectionMediaUrls(
  supabase: any,
  sections: any[],
  getPlanId: (section: any) => string | undefined,
) {
  // Batch-fetch assets for any media_key referenced by sections lacking a
  // direct file_url/storage_path. Lets us fix legacy plans where the only
  // pointer is data_json.media_key → assets.related_id.
  const mediaKeys = Array.from(new Set(
    sections
      .filter((s) => MEDIA_SECTION_TYPES.has(s.section_type))
      .map((s) => s?.data_json?.media_key)
      .filter((k: any) => typeof k === "string" && k.length > 0),
  ));
  const assetByMediaKey = new Map<string, string>();
  if (mediaKeys.length > 0) {
    const relIds = mediaKeys.map((k) => `media:${k}`);
    const { data: assetRows } = await supabase
      .from("assets")
      .select("related_id, file_url")
      .in("related_id", relIds);
    for (const a of assetRows || []) {
      const key = String(a.related_id).slice("media:".length);
      if (a.file_url) assetByMediaKey.set(key, a.file_url);
    }
  }

  const resolved = await Promise.all(sections.map(async (section) => {
    if (!MEDIA_SECTION_TYPES.has(section.section_type)) return section;
    const url = await resolveMediaUrlFromSection(supabase, section, assetByMediaKey);
    if (url) return { ...section, file_url: url, _resolved: true };
    return section;
  }));
  const finalSections = await legacyResolveMediaUrls(supabase, resolved, getPlanId);
  // HTML reports (cephalometric / html_doc) embed the signed URL directly so
  // the iframe renders the author's document verbatim — no server-side
  // parsing, no DOMPurify pass. This avoids layout drift on shared links.
  return finalSections.map((s: any) => {
    const { _resolved, ...rest } = s;
    return rest;
  });
}

/** Sanitize notes: omit raw JSON metadata strings */
function sanitizeNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const trimmed = notes.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return null;
  return notes;
}

function publicPlan(plan: any) {
  return {
    id: plan.id,
    phase_id: plan.phase_id,
    plan_name: plan.plan_name,
    plan_date: plan.plan_date,
    notes: sanitizeNotes(plan.notes),
    status: plan.status,
  };
}

function norm(v: unknown): string { return String(v || "").toLowerCase().replace(/\s+/g, " ").trim(); }

function splitBuilderCaption(caption: unknown) {
  const raw = String(caption || "").trim();
  const delimiter = raw.includes(" — ") ? " — " : raw.includes(" – ") ? " – " : "";
  if (!delimiter) return { sectionTitle: raw, elementLabel: raw };
  const [sectionTitle, ...rest] = raw.split(delimiter);
  return { sectionTitle: sectionTitle.trim(), elementLabel: rest.join(" — ").trim() };
}

function elementTypesToPlanTypes(type: string): string[] {
  const map: Record<string, string[]> = {
    ipr_data: ["ipr"], ipr_only: ["ipr"], ipr_combined: ["ipr", "movement"],
    tooth_movement: ["movement"], movement_only: ["movement"], feasibility: ["feasibility"],
    image: ["image"], images: ["image"], gallery: ["image"], video: ["video"], audio: ["audio"],
    model_analysis: ["model_analysis"], cephalometric: ["cephalometric"], tooth_chart: ["tooth_chart"],
    table: ["table"], key_value_table: ["table"], single_line: ["form"], text: ["form"],
    multi_line: ["form"], textarea: ["form"], wysiwyg: ["form"], number: ["form"], date: ["form"],
    yes_no: ["form"], radio: ["form"], checkbox: ["form"], dropdown: ["form"], notes: ["form"],
    file: ["form"], pdf_doc: ["form"], html_doc: ["form"], signature: ["form"],
  };
  return map[type] || [];
}

async function loadBranding(supabase: any) {
  const { data } = await supabase
    .from("branding_settings")
    .select("logo_url, watermark_text, watermark_opacity, watermark_position, allow_companion_download")
    .eq("scope", "global")
    .maybeSingle();
  return data || null;
}

/** Resolve each plan's source preset fields so shared views can overlay
 *  renamed builder section titles onto plan tabs. */
async function loadPresetFieldsByPlan(
  supabase: any,
  plans: Array<{ id: string; notes: string | null; phase_id?: string; plan_preset_id?: string | null; case_request_id?: string | null }>,
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const planPresetIdByPlan: Record<string, string> = {};
  const caseReqIdByPlan: Record<string, string> = {};
  const unresolvedPlanIds = new Set(plans.map((p) => p.id));
  for (const p of plans) {
    // notes is usually HTML, occasionally a JSON blob with embedded metadata.
    // Parse it defensively — a JSON.parse throw must NOT skip the direct
    // plan_preset_id assignment below (that was the bug that made every
    // shared link fall through to fuzzy inference and pick the wrong preset).
    let meta: any = null;
    if (p.notes) {
      try { meta = JSON.parse(p.notes); } catch { /* notes is HTML, not JSON */ }
    }
    if (p.plan_preset_id) planPresetIdByPlan[p.id] = p.plan_preset_id;
    else if (meta?.plan_preset_id) planPresetIdByPlan[p.id] = meta.plan_preset_id;
    else if (p.case_request_id) caseReqIdByPlan[p.id] = p.case_request_id;
    else if (meta?.case_request_id) caseReqIdByPlan[p.id] = meta.case_request_id;
  }
  const reqIds = [...new Set(Object.values(caseReqIdByPlan))];
  if (reqIds.length > 0) {
    const { data: reqs } = await supabase.from("case_requests").select("id, request_type").in("id", reqIds);
    const reqTypeById = new Map<string, string>();
    for (const r of reqs || []) reqTypeById.set(r.id, r.request_type);
    const { data: presets } = await supabase
      .from("presets").select("id, name, description, category")
      .in("category", ["request_type", "plan_preset"]);
    for (const [planId, reqId] of Object.entries(caseReqIdByPlan)) {
      const rt = reqTypeById.get(reqId);
      if (!rt) continue;
      const rtPreset = (presets || []).find((p: any) => p.category === "request_type" && p.name === rt);
      const linkedId = rtPreset?.description;
      if (linkedId) planPresetIdByPlan[planId] = linkedId;
    }
  }
  Object.keys(planPresetIdByPlan).forEach((id) => unresolvedPlanIds.delete(id));
  if (unresolvedPlanIds.size > 0) {
    const { data: sectionRows } = await supabase
      .from("plan_sections")
      .select("plan_id, section_type, data_json, caption")
      .in("plan_id", [...unresolvedPlanIds]);
    const wantedByPlan = new Map<string, Set<string>>();
    for (const row of sectionRows || []) {
      const data = row.data_json || {};
      const sectionId = data?._builder?.section_id || data?.element?.section_id;
      const elementId = data?._builder?.element_id || data?.element?.id;
      const sectionTitle = data?._builder?.section_title || data?.section_title || data?.element?.section_title || splitBuilderCaption(row.caption).sectionTitle;
      const elementLabel = data?._builder?.element_label || data?.element?.label || splitBuilderCaption(row.caption).elementLabel;
      if (!sectionId && !elementId && !sectionTitle && !elementLabel && !row.section_type) continue;
      const set = wantedByPlan.get(row.plan_id) || new Set<string>();
      if (sectionId) set.add(`section:${sectionId}`);
      if (elementId) set.add(`element:${elementId}`);
      if (row.section_type) set.add(`type:${row.section_type}`);
      if (sectionTitle) set.add(`title:${norm(sectionTitle)}`);
      if (elementLabel) set.add(`label:${norm(elementLabel)}`);
      wantedByPlan.set(row.plan_id, set);
    }
    if (wantedByPlan.size > 0) {
      const { data: allPlanPresets } = await supabase
        .from("presets")
        .select("id, fields")
        .eq("category", "plan_preset")
        .eq("is_deleted", false);
      const idsForPreset = (fields: any): Set<string> => {
        const ids = new Set<string>();
        if (!Array.isArray(fields)) return ids;
        const sections = fields.some((n: any) => n?.kind === "section")
          ? fields.filter((n: any) => n?.kind === "section")
          : fields.map((el: any) => ({ id: el?.section_id || `sec_${el?.id}`, elements: [el] }));
        for (const section of sections) {
          if (section?.id) ids.add(`section:${String(section.id)}`);
          if (section?.title) ids.add(`title:${norm(section.title)}`);
          for (const el of section?.elements || []) {
            if (el?.id) ids.add(`element:${String(el.id)}`);
            if (el?.label) ids.add(`label:${norm(el.label)}`);
            for (const t of elementTypesToPlanTypes(String(el?.type || ""))) ids.add(`type:${t}`);
          }
        }
        return ids;
      };
      const presetIds = (allPlanPresets || []).map((p: any) => ({ id: p.id, ids: idsForPreset(p.fields) }));
      for (const [planId, wanted] of wantedByPlan.entries()) {
        let best: { id: string; score: number } | null = null;
        for (const preset of presetIds) {
          let score = 0;
          wanted.forEach((id) => {
            if (preset.ids.has(id)) score += id.startsWith("section:") || id.startsWith("element:") ? 4 : id.startsWith("title:") || id.startsWith("label:") ? 2 : 1;
          });
          if (score > (best?.score || 0)) best = { id: preset.id, score };
        }
        if (best?.score) planPresetIdByPlan[planId] = best.id;
      }
    }
  }
  const presetIds = [...new Set(Object.values(planPresetIdByPlan))];
  if (presetIds.length === 0) return out;
  const { data: presetRows } = await supabase.from("presets").select("id, fields").in("id", presetIds);
  const fieldsById = new Map<string, unknown>();
  for (const p of presetRows || []) fieldsById.set(p.id, p.fields);
  for (const [planId, presetId] of Object.entries(planPresetIdByPlan)) {
    const f = fieldsById.get(presetId);
    if (f != null) out[planId] = f;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const token = url.searchParams.get("token");
    const type = url.searchParams.get("type");

    if (!token || !type) {
      return new Response(JSON.stringify({ ok: false, error: "Missing token or type" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Public unauthenticated endpoint — rate-limit by hashed IP to prevent
    // share-token enumeration / scraping. Two buckets: per-IP burst limit and
    // per-token slower limit.
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      || req.headers.get("cf-connecting-ip") || "unknown";
    const ipHash = await hashIp(ip);
    const ipRl = await checkRateLimit(supabase, null, `share:ip:${ipHash}`, 60, 60);
    if (!ipRl.ok) return rateLimitResponse(ipRl, corsHeaders);
    const tokenRl = await checkRateLimit(supabase, null, `share:tok:${token.slice(0, 24)}`, 200, 3600);
    if (!tokenRl.ok) return rateLimitResponse(tokenRl, corsHeaders);

    const branding = await loadBranding(supabase);

    if (type === "report") {
      // Token presence is the source of truth for "is this shared?" — if the
      // admin generated a share_token we honour it regardless of editorial
      // status (draft / saved / published). Revocation / expiry are enforced
      // separately via isTokenLive() below.
      const { data: plan, error: planErr } = await supabase
        .from("treatment_plans")
        .select("*")
        .eq("share_token", token)
        .or("is_deleted.is.null,is_deleted.eq.false")
        .maybeSingle();

      if (planErr || !plan) {
        return new Response(JSON.stringify({ ok: false, error: "Report not found." }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!isTokenLive(plan)) {
        return new Response(JSON.stringify({ ok: false, error: "This share link is no longer active.", revoked: true }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Resolve patient info through phases → patients
      let patientInfo: { patient_name: string; patient_id_label: string | null } | null = null;
      const { data: phase } = await supabase
        .from("phases")
        .select("patient_id")
        .eq("id", plan.phase_id)
        .single();
      if (phase) {
        const { data: pat } = await supabase
          .from("patients")
          .select("patient_name, patient_id_label")
          .eq("id", phase.patient_id)
          .single();
        if (pat) patientInfo = pat;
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

      await logShareView(supabase, req, token, "report", phase?.patient_id ?? null);

      return new Response(JSON.stringify({
        patient: patientInfo || { patient_name: "Patient", patient_id_label: null },
        plan: { plan_name: plan.plan_name, plan_date: plan.plan_date, notes: sanitizeNotes(plan.notes) },
        sections: resolvedSections,
        remarks: (remarks || []).map((r: any) => ({ remark_text: r.remark_text, created_at: r.created_at })),
        branding,
        presetFieldsByPlan: await loadPresetFieldsByPlan(supabase, [{ id: plan.id, notes: plan.notes, plan_preset_id: plan.plan_preset_id || null, case_request_id: plan.case_request_id || null }]),
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (type === "phase") {
      const { data: phase, error: phErr } = await supabase
        .from("phases")
        .select("id, phase_name, phase_order, patient_id, share_token_revoked_at, share_token_expires_at")
        .eq("share_token", token)
        .or("is_deleted.is.null,is_deleted.eq.false")
        .single();

      if (phErr || !phase) {
        return new Response(JSON.stringify({ ok: false, error: "Phase not found." }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!isTokenLive(phase)) {
        return new Response(JSON.stringify({ ok: false, error: "This share link is no longer active.", revoked: true }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: patient } = await supabase
        .from("patients")
        .select("patient_name, patient_id_label")
        .eq("id", phase.patient_id)
        .single();

      const { data: planData } = await supabase
        .from("treatment_plans")
        .select("id, phase_id, plan_name, plan_date, notes, status, plan_preset_id, case_request_id")
        .eq("phase_id", phase.id)
        .or("is_deleted.is.null,is_deleted.eq.false")
        .order("sort_order");
      const rawPlans = planData || [];
      const plans = rawPlans.map(publicPlan);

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

      await logShareView(supabase, req, token, "phase", phase.patient_id);

      return new Response(JSON.stringify({
        patient: patient ? { patient_name: patient.patient_name, patient_id_label: patient.patient_id_label } : { patient_name: "Patient", patient_id_label: null },
        phases: [{ id: phase.id, phase_name: phase.phase_name, phase_order: phase.phase_order }],
        plans,
        sections,
        remarks,
        branding,
        presetFieldsByPlan: await loadPresetFieldsByPlan(supabase, rawPlans),
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (type === "journey") {
      const { data: patient, error: pErr } = await supabase
        .from("patients")
        .select("id, patient_name, patient_id_label, share_token_revoked_at, share_token_expires_at")
        .eq("share_token", token)
        .single();

      if (pErr || !patient) {
        return new Response(JSON.stringify({ ok: false, error: "Patient journey not found." }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!isTokenLive(patient)) {
        return new Response(JSON.stringify({ ok: false, error: "This share link is no longer active.", revoked: true }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: phases } = await supabase
        .from("phases")
        .select("id, phase_name, phase_order")
        .eq("patient_id", patient.id)
        .or("is_deleted.is.null,is_deleted.eq.false")
        .order("phase_order");

      let plans: any[] = [];
      let rawPlansForPreset: any[] = [];
      let sections: any[] = [];
      let remarks: any[] = [];

      if (phases && phases.length > 0) {
        const phaseIds = phases.map((p: any) => p.id);
        const { data: planData } = await supabase
          .from("treatment_plans")
          .select("id, phase_id, plan_name, plan_date, notes, status, plan_preset_id, case_request_id")
          .in("phase_id", phaseIds)
          .or("is_deleted.is.null,is_deleted.eq.false")
          .order("sort_order");
        const rawPlans = planData || [];
        rawPlansForPreset = rawPlans;
        plans = rawPlans.map(publicPlan);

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

      await logShareView(supabase, req, token, "journey", patient.id);

      return new Response(JSON.stringify({
        ok: true,
        patient: { patient_name: patient.patient_name, patient_id_label: patient.patient_id_label },
        phases: phases || [],
        plans,
        sections,
        remarks,
        branding,
        presetFieldsByPlan: await loadPresetFieldsByPlan(supabase, rawPlansForPreset),
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: false, error: "Invalid type" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: "Internal error" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
