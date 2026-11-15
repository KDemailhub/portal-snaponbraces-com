/**
 * get-shared-report — public read endpoint for /report/:token, /phase/:token,
 * /journey/:token share pages. Ported from
 * supabase/functions/get-shared-report/index.ts.
 */
import { getRequest } from '@tanstack/react-start/server';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { checkRateLimit, RateLimitError } from '@/lib/rate-limit.server';
import { attachEmbedSources } from '@/lib/plan-embed.server';
import { guestRemarkStatus } from '@/lib/guest-remark.server';

export interface GetSharedReportInput {
  token: string;
  type: 'report' | 'phase' | 'journey';
  /** Optional viewer PIN, when the link is PIN-protected. */
  pin?: string | null;
}

export function validateGetSharedReport(data: unknown): GetSharedReportInput {
  const d = (data ?? {}) as Partial<GetSharedReportInput>;
  const token = d.token;
  const type = d.type;
  if (!token || !type) throw new Error('This report link is incomplete. Please ask for a new link.');
  if (type !== 'report' && type !== 'phase' && type !== 'journey') throw new Error('Invalid type');
  const pin = typeof d.pin === 'string' ? d.pin.trim().slice(0, 32) : null;
  return { token, type, pin };
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * PIN gate for plan/phase share links. Mirrors `set_share_token_pin` in SQL:
 * sha256(pin || row id). Returns null when access is allowed, or the payload
 * the public page should render instead.
 */
export async function pinGate(
  row: { id: string; share_token_pin_hash?: string | null },
  pin: string | null | undefined,
): Promise<{ ok: false; needs_pin: true; error: string } | null> {
  if (!row.share_token_pin_hash) return null;
  if (!pin) return { ok: false, needs_pin: true, error: 'This link is protected. Enter the PIN to continue.' };
  const hashed = await sha256Hex(`${pin}${row.id}`);
  if (hashed !== row.share_token_pin_hash) {
    return { ok: false, needs_pin: true, error: 'Incorrect PIN. Please try again.' };
  }
  return null;
}

export async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(ip + '|share-link-salt');
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export function isTokenLive(row: { share_token_revoked_at?: string | null; share_token_expires_at?: string | null }): boolean {
  if (row.share_token_revoked_at) return false;
  if (row.share_token_expires_at && new Date(row.share_token_expires_at) <= new Date()) return false;
  return true;
}

async function logShareView(
  supabase: typeof supabaseAdmin,
  token: string,
  tokenType: string,
  patientId: string | null,
) {
  try {
    const req = getRequest();
    const ip = req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req?.headers.get('cf-connecting-ip') || 'unknown';
    const ua = req?.headers.get('user-agent') || null;
    const ref = req?.headers.get('referer') || null;
    const ipHash = await hashIp(ip);
    await supabase.from('share_link_views').insert({
      token, token_type: tokenType, patient_id: patientId, ip_hash: ipHash, user_agent: ua, referrer: ref,
    });
  } catch { /* swallow audit failures */ }
}

const MEDIA_SECTION_TYPES = new Set([
  'image', 'video', 'audio',
  'model_analysis', 'cephalometric',
  'pdf_doc', 'html_doc', 'file', 'form',
]);
const SHARE_URL_TTL = 60 * 60 * 6; // 6 h
const PUBLIC_PATH_RE = /\/object\/(?:public|sign)\/case-files\/([^?]+)/i;

function pathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) return url.replace(/^\/+/, '');
  const m = url.match(PUBLIC_PATH_RE);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

async function signPath(supabase: typeof supabaseAdmin, path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('case-files').createSignedUrl(path, SHARE_URL_TTL);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

async function resolveMediaUrlFromSection(
  supabase: typeof supabaseAdmin,
  section: { section_type: string; file_url?: string | null; data_json?: any; sort_order: number },
  assetByMediaKey?: Map<string, string>,
): Promise<string | null> {
  const storagePath = section.data_json?.storage_path || section.data_json?.value?.storage_path || section.data_json?.value?.path;
  if (storagePath && typeof storagePath === 'string') {
    const signed = await signPath(supabase, storagePath);
    if (signed) return signed;
  }
  const valueUrl = typeof section.data_json?.value === 'string'
    ? section.data_json.value
    : section.data_json?.value?.file_url || section.data_json?.value?.url;
  const rawUrl = section.file_url || valueUrl;
  if (rawUrl && !/^(?:blob|data):/i.test(rawUrl)) {
    // Current uploads store a bare private-storage path in file_url. Older
    // rows may hold a public or signed URL; both resolve to the same object.
    const path = pathFromUrl(rawUrl);
    if (path) {
      const signed = await signPath(supabase, path);
      if (signed) return signed;
    }
  }
  const mediaKey = section.data_json?.media_key;
  if (mediaKey && typeof mediaKey === 'string' && assetByMediaKey) {
    const assetUrl = assetByMediaKey.get(mediaKey);
    if (assetUrl) {
      const path = pathFromUrl(assetUrl);
      if (path) {
        const signed = await signPath(supabase, path);
        if (signed) return signed;
      }
    }
  }
  return null;
}

async function legacyResolveMediaUrls(
  supabase: typeof supabaseAdmin,
  sections: any[],
  getPlanId: (section: any) => string | undefined,
): Promise<any[]> {
  const needsResolution = sections.filter(
    (s) =>
      MEDIA_SECTION_TYPES.has(s.section_type) &&
      !s._resolved &&
      (!s.file_url || s.file_url.startsWith('blob:') || !/^https?:\/\//i.test(s.file_url)),
  );
  if (needsResolution.length === 0) return sections;

  const planIds = [...new Set(needsResolution.map((s) => getPlanId(s)).filter(Boolean))] as string[];
  if (planIds.length === 0) return sections;

  const { data: rootData } = await supabase.storage.from('case-files').list('', { limit: 1000 });
  const rootFolders = (rootData || [])
    .map((entry: any) => entry.name)
    .filter((name: string) => !!name && !name.includes('.'));

  const mediaMaps = new Map<string, Map<string, string>>();

  for (const planId of planIds) {
    const mediaMap = new Map<string, string>();
    for (const rootFolder of rootFolders) {
      const basePath = `${rootFolder}/${planId}`;
      const { data: files } = await supabase.storage.from('case-files').list(basePath, { limit: 100 });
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
    if (section.file_url && !section.file_url.startsWith('blob:') && /^https?:\/\//i.test(section.file_url)) return section;
    const planId = getPlanId(section);
    if (!planId) return section;
    const resolvedUrl = mediaMaps.get(planId)?.get(`${section.section_type}:${section.sort_order}`);
    return resolvedUrl ? { ...section, file_url: resolvedUrl, _resolved: true } : section;
  });
}

async function resolveSectionMediaUrls(
  supabase: typeof supabaseAdmin,
  sections: any[],
  getPlanId: (section: any) => string | undefined,
) {
  const mediaKeys = Array.from(new Set(
    sections
      .filter((s) => MEDIA_SECTION_TYPES.has(s.section_type))
      .map((s) => s?.data_json?.media_key)
      .filter((k: any) => typeof k === 'string' && k.length > 0),
  ));
  const assetByMediaKey = new Map<string, string>();
  if (mediaKeys.length > 0) {
    const relIds = mediaKeys.map((k) => `media:${k}`);
    const { data: assetRows } = await supabase
      .from('assets')
      .select('related_id, file_url')
      .in('related_id', relIds);
    for (const a of assetRows || []) {
      const key = String(a.related_id).slice('media:'.length);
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
  return finalSections.map((s: any) => {
    const { _resolved, ...rest } = s;
    // Never expose a raw private path or an expired signed URL when fresh
    // signing failed. External non-storage URLs remain supported.
    if (!_resolved && MEDIA_SECTION_TYPES.has(s.section_type) && s.file_url) {
      const raw = String(s.file_url);
      if (!/^https?:\/\//i.test(raw) || PUBLIC_PATH_RE.test(raw)) {
        return { ...rest, file_url: null };
      }
    }
    return rest;
  });
}

function sanitizeNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const trimmed = notes.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return null;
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

async function loadBranding(supabase: typeof supabaseAdmin) {
  const { data } = await supabase
    .from('branding_settings')
    .select('logo_url, watermark_text, watermark_opacity, watermark_position, allow_companion_download')
    .eq('scope', 'global')
    .maybeSingle();
  return data || null;
}

async function loadPresetFieldsByPlan(
  supabase: typeof supabaseAdmin,
  plans: Array<{ id: string; notes: string | null; phase_id?: string; plan_preset_id?: string | null; case_request_id?: string | null }>,
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const planPresetIdByPlan: Record<string, string> = {};
  const caseReqIdByPlan: Record<string, string> = {};
  for (const p of plans) {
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
    const { data: reqs } = await supabase.from('case_requests').select('id, request_type').in('id', reqIds);
    const reqTypeById = new Map<string, string>();
    for (const r of reqs || []) reqTypeById.set(r.id, r.request_type);
    const { data: presets } = await supabase
      .from('presets').select('id, name, description, category')
      .eq('is_deleted', false)
      .in('category', ['request_type', 'plan_preset']);
    for (const [planId, reqId] of Object.entries(caseReqIdByPlan)) {
      const rt = reqTypeById.get(reqId);
      if (!rt) continue;
      const rtPreset = (presets || []).find((p: any) => p.category === 'request_type' && p.name === rt);
      const linkedId = rtPreset?.description;
      if (linkedId) planPresetIdByPlan[planId] = linkedId;
    }
  }
  const presetIds = [...new Set(Object.values(planPresetIdByPlan))];
  if (presetIds.length === 0) return out;
  const { data: presetRows } = await supabase.from('presets').select('id, fields').eq('is_deleted', false).in('id', presetIds);
  const fieldsById = new Map<string, unknown>();
  for (const p of presetRows || []) fieldsById.set(p.id, p.fields);
  for (const [planId, presetId] of Object.entries(planPresetIdByPlan)) {
    const f = fieldsById.get(presetId);
    if (f != null) out[planId] = f;
  }
  return out;
}

export async function handleGetSharedReport(input: GetSharedReportInput) {
  try {
    const { token, type, pin } = input;
    const supabase = supabaseAdmin;

    const req = getRequest();
    const ip = req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || req?.headers.get('cf-connecting-ip') || 'unknown';
    const ipHash = await hashIp(ip);
    const ipRl = await checkRateLimit(supabase, null, `share:ip:${ipHash}`, 60, 60);
    if (!ipRl.ok) throw new RateLimitError(ipRl);
    const tokenRl = await checkRateLimit(supabase, null, `share:tok:${token.slice(0, 24)}`, 200, 3600);
    if (!tokenRl.ok) throw new RateLimitError(tokenRl);

    const branding = await loadBranding(supabase);

    if (type === 'report') {
      const { data: plan, error: planErr } = await supabase
        .from('treatment_plans')
        .select('*')
        .eq('share_token', token)
        .or('is_deleted.is.null,is_deleted.eq.false')
        .maybeSingle();

      if (planErr || !plan) {
        return { ok: false, error: 'Report not found.' };
      }
      if (!isTokenLive(plan)) {
        return { ok: false, error: 'This share link is no longer active.', revoked: true };
      }
      const planGate = await pinGate(plan, pin);
      if (planGate) return planGate;

      let patientInfo: { patient_name: string; patient_id_label: string | null } | null = null;
      const { data: phase, error: phaseError } = await supabase
        .from('phases')
        .select('patient_id, is_deleted')
        .eq('id', plan.phase_id)
        .single();
      if (phaseError || !phase || phase.is_deleted === true) {
        return { ok: false, error: 'This share link is no longer active.', revoked: true };
      }
      const { data: pat, error: patientError } = await supabase
        .from('patients')
        .select('patient_name, patient_id_label, archived_at')
        .eq('id', phase.patient_id)
        .single();
      if (patientError || !pat || pat.archived_at) {
        return { ok: false, error: 'This share link is no longer active.', revoked: true };
      }
      patientInfo = { patient_name: pat.patient_name, patient_id_label: pat.patient_id_label };

      const [{ data: sections }, { data: remarks }] = await Promise.all([
        supabase.from('plan_sections').select('section_type, data_json, caption, file_url, sort_order').eq('plan_id', plan.id).order('sort_order'),
        supabase.from('plan_remarks').select('remark_text, created_at, user_id, is_guest, guest_name, guest_location').eq('plan_id', plan.id).order('created_at', { ascending: false }),
      ]);

      const resolvedSections = await attachEmbedSources(
        await resolveSectionMediaUrls(supabase, sections || [], () => plan.id),
        () => plan.id,
        token,
      );

      await logShareView(supabase, token, 'report', phase?.patient_id ?? null);

      return {
        patient: patientInfo || { patient_name: 'Patient', patient_id_label: null },
        plan: { plan_name: plan.plan_name, plan_date: plan.plan_date, notes: sanitizeNotes(plan.notes) },
        sections: resolvedSections,
        remarks: (remarks || []).map((r: any) => ({
          remark_text: r.remark_text,
          created_at: r.created_at,
          is_guest: !!r.is_guest,
          // Guest contact details stay staff-only; holders of the link see the
          // name and coarse location only.
          guest_name: r.is_guest ? r.guest_name : null,
          guest_location: r.is_guest ? r.guest_location : null,
        })),
        guest_remarks: await guestRemarkStatus(plan, token),
        branding,
        presetFieldsByPlan: await loadPresetFieldsByPlan(supabase, [{ id: plan.id, notes: plan.notes, plan_preset_id: plan.plan_preset_id || null, case_request_id: plan.case_request_id || null }]),
      };
    }

    if (type === 'phase') {
      const { data: phase, error: phErr } = await supabase
        .from('phases')
        .select('id, phase_name, phase_order, patient_id, share_token_revoked_at, share_token_expires_at, share_token_pin_hash, guest_remarks_enabled, guest_remark_cap')
        .eq('share_token', token)
        .or('is_deleted.is.null,is_deleted.eq.false')
        .single();

      if (phErr || !phase) {
        return { ok: false, error: 'Phase not found.' };
      }
      if (!isTokenLive(phase)) {
        return { ok: false, error: 'This share link is no longer active.', revoked: true };
      }
      const phaseGate = await pinGate(phase, pin);
      if (phaseGate) return phaseGate;

      const { data: patient, error: patientError } = await supabase
        .from('patients')
        .select('patient_name, patient_id_label, archived_at')
        .eq('id', phase.patient_id)
        .single();
      if (patientError || !patient || patient.archived_at) {
        return { ok: false, error: 'This share link is no longer active.', revoked: true };
      }

      const { data: planData } = await supabase
        .from('treatment_plans')
        .select('id, phase_id, plan_name, plan_date, notes, status, plan_preset_id, case_request_id')
        .eq('phase_id', phase.id)
        .or('is_deleted.is.null,is_deleted.eq.false')
        .order('sort_order');
      const rawPlans = planData || [];
      const plans = rawPlans.map(publicPlan);

      let sections: any[] = [];
      let remarks: any[] = [];
      if (plans.length > 0) {
        const planIds = plans.map((p: any) => p.id);
        const [{ data: secData }, { data: remData }] = await Promise.all([
          supabase.from('plan_sections').select('plan_id, section_type, data_json, file_url, caption, sort_order').in('plan_id', planIds).order('sort_order'),
          supabase.from('plan_remarks').select('plan_id, remark_text, created_at, is_guest, guest_name, guest_location').in('plan_id', planIds).order('created_at'),
        ]);
        sections = await attachEmbedSources(
          await resolveSectionMediaUrls(supabase, secData || [], (s: any) => s.plan_id),
          (s: any) => s.plan_id,
          token,
        );
        remarks = (remData || []).map((r: any) => ({
          ...r,
          guest_name: r.is_guest ? r.guest_name : null,
          guest_location: r.is_guest ? r.guest_location : null,
        }));
      }

      await logShareView(supabase, token, 'phase', phase.patient_id);

      return {
        patient: patient ? { patient_name: patient.patient_name, patient_id_label: patient.patient_id_label } : { patient_name: 'Patient', patient_id_label: null },
        phases: [{ id: phase.id, phase_name: phase.phase_name, phase_order: phase.phase_order }],
        plans,
        sections,
        remarks,
        // Phase links carry their own remark switch and cap.
        guest_remarks: await guestRemarkStatus(phase, token),
        branding,
        presetFieldsByPlan: await loadPresetFieldsByPlan(supabase, rawPlans),
      };
    }

    if (type === 'journey') {
      const { data: patient, error: pErr } = await supabase
        .from('patients')
        .select('id, patient_name, patient_id_label, archived_at, share_token_revoked_at, share_token_expires_at, share_token_pin_hash')
        .eq('share_token', token)
        .single();

      if (pErr || !patient) {
        return { ok: false, error: 'Patient journey not found.' };
      }
      if (patient.archived_at || !isTokenLive(patient)) {
        return { ok: false, error: 'This share link is no longer active.', revoked: true };
      }
      if (patient.share_token_pin_hash) {
        if (!pin) {
          return { ok: false, needs_pin: true, error: 'This link is protected. Enter the PIN to continue.' };
        }
        const { data: hashed } = await supabase.rpc('hash_portal_pin', { _patient_id: patient.id, _pin: pin });
        if (hashed !== patient.share_token_pin_hash) {
          return { ok: false, needs_pin: true, error: 'Incorrect PIN. Please try again.' };
        }
      }

      const { data: phases } = await supabase
        .from('phases')
        .select('id, phase_name, phase_order')
        .eq('patient_id', patient.id)
        .or('is_deleted.is.null,is_deleted.eq.false')
        .order('phase_order');

      let plans: any[] = [];
      let rawPlansForPreset: any[] = [];
      let sections: any[] = [];
      let remarks: any[] = [];

      if (phases && phases.length > 0) {
        const phaseIds = phases.map((p: any) => p.id);
        const { data: planData } = await supabase
          .from('treatment_plans')
          .select('id, phase_id, plan_name, plan_date, notes, status, plan_preset_id, case_request_id')
          .in('phase_id', phaseIds)
          .or('is_deleted.is.null,is_deleted.eq.false')
          .order('sort_order');
        const rawPlans = planData || [];
        rawPlansForPreset = rawPlans;
        plans = rawPlans.map(publicPlan);

        if (plans.length > 0) {
          const planIds = plans.map((p: any) => p.id);
          const [{ data: secData }, { data: remData }] = await Promise.all([
            supabase.from('plan_sections').select('plan_id, section_type, data_json, file_url, caption, sort_order').in('plan_id', planIds).order('sort_order'),
            supabase.from('plan_remarks').select('plan_id, remark_text, created_at, is_guest, guest_name, guest_location').in('plan_id', planIds).order('created_at'),
          ]);
          sections = await attachEmbedSources(
            await resolveSectionMediaUrls(supabase, secData || [], (section: any) => section.plan_id),
            (section: any) => section.plan_id,
            token,
          );
          remarks = (remData || []).map((r: any) => ({
            ...r,
            guest_name: r.is_guest ? r.guest_name : null,
            guest_location: r.is_guest ? r.guest_location : null,
          }));
        }
      }

      await logShareView(supabase, token, 'journey', patient.id);

      return {
        ok: true,
        patient: { patient_name: patient.patient_name, patient_id_label: patient.patient_id_label },
        phases: phases || [],
        plans,
        sections,
        remarks,
        branding,
        presetFieldsByPlan: await loadPresetFieldsByPlan(supabase, rawPlansForPreset),
      };
    }

    return { ok: false, error: 'Invalid type' };
  } catch (err) {
    if (err instanceof RateLimitError) throw err;
    return { ok: false, error: 'Internal error' };
  }
}
