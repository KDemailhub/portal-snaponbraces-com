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
        .in('category', ['request_type', 'plan_preset']);
      const reqType = presets?.find((p: any) => p.category === 'request_type' && p.name === req.request_type);
      const linkedPlan = reqType?.description ? presets?.find((p: any) => p.id === reqType.description) : null;
      if (linkedPlan) presetId = linkedPlan.id;
    }
  }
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