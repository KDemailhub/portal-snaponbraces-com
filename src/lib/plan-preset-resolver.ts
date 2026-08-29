/**
 * Resolve the source preset's `fields` for a saved treatment plan.
 * Used to overlay renamed builder section titles onto legacy plan_sections.
 */
import { supabase } from '@/integrations/supabase/client';
import { normalizeFields } from '@/lib/form-builder';

const cache = new Map<string, unknown | null>();
const idCache = new Map<string, string | null>();

function parseMeta(notes: string | null | undefined): any {
  if (!notes) return null;
  try { return JSON.parse(notes); } catch { return null; }
}

function idsFromPresetFields(fields: unknown): Set<string> {
  const ids = new Set<string>();
  for (const section of normalizeFields(fields)) {
    if (section.id) ids.add(`section:${section.id}`);
    if (section.title) ids.add(`title:${norm(section.title)}`);
    for (const el of section.elements) if (el.id) ids.add(`element:${el.id}`);
    for (const el of section.elements) {
      if (el.label) ids.add(`label:${norm(el.label)}`);
      for (const t of elementTypesToPlanTypes(el.type)) ids.add(`type:${t}`);
    }
  }
  return ids;
}

function norm(v: unknown): string { return String(v || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

function splitBuilderCaption(caption: unknown) {
  const raw = String(caption || '').trim();
  const delimiter = raw.includes(' — ') ? ' — ' : raw.includes(' – ') ? ' – ' : '';
  if (!delimiter) return { sectionTitle: raw, elementLabel: raw };
  const [sectionTitle, ...rest] = raw.split(delimiter);
  return { sectionTitle: sectionTitle.trim(), elementLabel: rest.join(' — ').trim() };
}

function elementTypesToPlanTypes(type: string): string[] {
  const map: Record<string, string[]> = {
    ipr_data: ['ipr'], ipr_only: ['ipr'], ipr_combined: ['ipr', 'movement'],
    tooth_movement: ['movement'], movement_only: ['movement'],
    feasibility: ['feasibility'], image: ['image'], images: ['image'], gallery: ['image'],
    video: ['video'], audio: ['audio'], model_analysis: ['model_analysis'], cephalometric: ['cephalometric'],
    tooth_chart: ['tooth_chart'], table: ['table'], key_value_table: ['table'],
      embed_url: ['embed'],
    single_line: ['form'], text: ['form'], multi_line: ['form'], textarea: ['form'], wysiwyg: ['form'],
    number: ['form'], date: ['form'], yes_no: ['form'], radio: ['form'], checkbox: ['form'], dropdown: ['form'],
    notes: ['form'], file: ['form'], pdf_doc: ['form'], html_doc: ['form'], signature: ['form'],
  };
  return map[type] || [];
}

async function inferPresetIdFromPlanSections(planId: string): Promise<string | null> {
  const { data: rows } = await supabase
    .from('plan_sections')
    .select('section_type, data_json, caption')
    .eq('plan_id', planId);
  const wanted = new Set<string>();
  for (const row of rows || []) {
    const data = (row as any).data_json || {};
    const sectionId = data?._builder?.section_id || data?.element?.section_id;
    const elementId = data?._builder?.element_id || data?.element?.id;
    const sectionTitle = data?._builder?.section_title || data?.section_title || data?.element?.section_title || splitBuilderCaption((row as any).caption).sectionTitle;
    const elementLabel = data?._builder?.element_label || data?.element?.label || splitBuilderCaption((row as any).caption).elementLabel;
    if (sectionId) wanted.add(`section:${sectionId}`);
    if (elementId) wanted.add(`element:${elementId}`);
    if ((row as any).section_type) wanted.add(`type:${(row as any).section_type}`);
    if (sectionTitle) wanted.add(`title:${norm(sectionTitle)}`);
    if (elementLabel) wanted.add(`label:${norm(elementLabel)}`);
  }
  if (wanted.size === 0) return null;

  const { data: presets } = await supabase
    .from('presets')
    .select('id, fields')
    .eq('category', 'plan_preset')
    .eq('is_deleted', false as any);
  let best: { id: string; score: number } | null = null;
  for (const preset of presets || []) {
    const ids = idsFromPresetFields((preset as any).fields);
    let score = 0;
    wanted.forEach((id) => {
      if (ids.has(id)) score += id.startsWith('section:') || id.startsWith('element:') ? 4 : id.startsWith('label:') || id.startsWith('title:') ? 2 : 1;
    });
    if (score > (best?.score || 0)) best = { id: (preset as any).id, score };
  }
  return best?.score ? best.id : null;
}

type PlanPresetSource = { id: string; notes: string | null; plan_preset_id?: string | null; case_request_id?: string | null };

/** Try (a) dedicated plan_preset_id (b) embedded metadata (c) request_type -> plan_preset chain. */
export async function resolvePresetIdForPlan(plan: PlanPresetSource): Promise<string | null> {
  if (idCache.has(plan.id)) return idCache.get(plan.id) ?? null;
  const meta = parseMeta(plan.notes);
  let presetId: string | null = plan.plan_preset_id || meta?.plan_preset_id || null;
  const caseRequestId = plan.case_request_id || meta?.case_request_id || null;
  if (!presetId && caseRequestId) {
    const { data: req } = await supabase.from('case_requests').select('request_type').eq('id', caseRequestId).maybeSingle();
    if (req?.request_type) {
      const { data: presets } = await supabase
        .from('presets')
        .select('id, description, name, category')
        .eq('is_deleted', false)
        .in('category', ['request_type', 'plan_preset']);
      const reqType = presets?.find((p: any) => p.category === 'request_type' && p.name === req.request_type);
      const linkedPlan = reqType?.description ? presets?.find((p: any) => p.id === reqType.description) : null;
      if (linkedPlan) presetId = linkedPlan.id;
    }
  }
  if (!presetId) presetId = await inferPresetIdFromPlanSections(plan.id);
  idCache.set(plan.id, presetId);
  return presetId;
}

export async function resolvePresetFieldsForPlan(plan: PlanPresetSource): Promise<unknown | null> {
  if (cache.has(plan.id)) return cache.get(plan.id) ?? null;
  const presetId = await resolvePresetIdForPlan(plan);
  if (!presetId) { cache.set(plan.id, null); return null; }

  const { data: preset } = await supabase.from('presets').select('fields').eq('id', presetId).maybeSingle();
  const fields = preset?.fields ?? null;
  cache.set(plan.id, fields);
  return fields;
}

/** Batch helper — resolves and returns a map keyed by plan id. */
export async function resolvePresetFieldsForPlans(plans: PlanPresetSource[]): Promise<Record<string, unknown | null>> {
  const out: Record<string, unknown | null> = {};
  await Promise.all(plans.map(async (p) => { out[p.id] = await resolvePresetFieldsForPlan(p); }));
  return out;
}

export function clearPlanPresetCache() { cache.clear(); idCache.clear(); }