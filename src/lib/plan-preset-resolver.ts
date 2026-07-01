/**
 * Resolve the source preset's `fields` for a saved treatment plan.
 * Used to overlay renamed builder section titles onto legacy plan_sections.
 */
import { supabase } from '@/integrations/supabase/client';

const cache = new Map<string, unknown | null>();
const idCache = new Map<string, string | null>();

function parseMeta(notes: string | null | undefined): any {
  if (!notes) return null;
  try { return JSON.parse(notes); } catch { return null; }
}

/** Try (a) embedded `plan_preset_id` (b) request_type -> plan_preset chain. */
export async function resolvePresetIdForPlan(plan: { id: string; notes: string | null }): Promise<string | null> {
  if (idCache.has(plan.id)) return idCache.get(plan.id) ?? null;
  const meta = parseMeta(plan.notes);
  let presetId: string | null = meta?.plan_preset_id || null;
  if (!presetId && meta?.case_request_id) {
    const { data: req } = await supabase.from('case_requests').select('request_type').eq('id', meta.case_request_id).maybeSingle();
    if (req?.request_type) {
      const { data: presets } = await supabase
        .from('presets')
        .select('id, description, name, category')
        .in('category', ['request_type', 'plan_preset']);
      const reqType = presets?.find((p: any) => p.category === 'request_type' && p.name === req.request_type);
      const linkedPlan = reqType?.description ? presets?.find((p: any) => p.id === reqType.description) : null;
      if (linkedPlan) presetId = linkedPlan.id;
    }
  }
  idCache.set(plan.id, presetId);
  return presetId;
}

export async function resolvePresetFieldsForPlan(plan: { id: string; notes: string | null }): Promise<unknown | null> {
  if (cache.has(plan.id)) return cache.get(plan.id) ?? null;
  const presetId = await resolvePresetIdForPlan(plan);
  if (!presetId) { cache.set(plan.id, null); return null; }

  const { data: preset } = await supabase.from('presets').select('fields').eq('id', presetId).maybeSingle();
  const fields = preset?.fields ?? null;
  cache.set(plan.id, fields);
  return fields;
}

/** Batch helper — resolves and returns a map keyed by plan id. */
export async function resolvePresetFieldsForPlans(plans: Array<{ id: string; notes: string | null }>): Promise<Record<string, unknown | null>> {
  const out: Record<string, unknown | null> = {};
  await Promise.all(plans.map(async (p) => { out[p.id] = await resolvePresetFieldsForPlan(p); }));
  return out;
}

export function clearPlanPresetCache() { cache.clear(); idCache.clear(); }