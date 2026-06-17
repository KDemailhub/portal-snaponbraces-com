/**
 * Terminology engine — service layer.
 *
 * Sits on top of the existing `presets` table (filter type='terminology').
 * Exposes:
 *   - listSections(scope)   → preset_sections rows for a scope
 *   - searchTerms(opts)     → autosuggest results (fast, ranked)
 *   - acceptChipPayload()   → shape stored on records (preset_tags jsonb)
 *
 * All reads are cached for 5 min, busted by the realtime subscription on
 * presets / preset_sections that usePresetsLive owns.
 */
import { supabase } from '@/integrations/supabase/client';

export type TerminologyScope = 'diagnosis' | 'plan' | 'notes' | 'lab' | string;

export interface PresetSection {
  id: string;
  scope: string;
  key: string;
  label: string;
  parent_id: string | null;
  sort_order: number;
  active: boolean;
}

export interface TerminologyTerm {
  id: string;
  name: string;
  code: string | null;
  scope: string | null;
  section: string | null;
  aliases: string[];
  remarks_template: string | null;
  long_note_template: string | null;
  specialty: string | null;
  sort_order: number | null;
  version: number | null;
  description: string | null;
}

export interface PresetTag {
  preset_id: string;
  code: string | null;
  label: string;
  section: string | null;
  scope: string | null;
  version: number | null;
}

const TTL = 5 * 60 * 1000;
const cache = new Map<string, { at: number; rows: any[] }>();
const get = (k: string) => {
  const hit = cache.get(k);
  return hit && Date.now() - hit.at < TTL ? hit.rows : null;
};
const put = (k: string, rows: any[]) => cache.set(k, { at: Date.now(), rows });

export function invalidateTerminologyCache() { cache.clear(); }

/** Sections defined for a scope, ordered. */
export async function listSections(scope: TerminologyScope): Promise<PresetSection[]> {
  const key = `sections:${scope}`;
  const hit = get(key);
  if (hit) return hit as PresetSection[];
  const { data, error } = await supabase
    .from('preset_sections')
    .select('id, scope, key, label, parent_id, sort_order, active')
    .eq('scope', scope)
    .eq('active', true)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  put(key, data ?? []);
  return (data ?? []) as PresetSection[];
}

/** All terms for a scope (and optional section), ordered for picker rendering. */
export async function listTerms(
  scope: TerminologyScope,
  section?: string | null,
): Promise<TerminologyTerm[]> {
  const key = `terms:${scope}:${section ?? '*'}`;
  const hit = get(key);
  if (hit) return hit as TerminologyTerm[];
  let q = supabase
    .from('presets')
    .select('id, name, code, scope, section, aliases, remarks_template, long_note_template, specialty, sort_order, version, description')
    .eq('type', 'terminology')
    .eq('active', true)
    .eq('scope', scope);
  if (section) q = q.eq('section', section);
  q = q.order('sort_order', { ascending: true }).order('name', { ascending: true }).limit(500);
  const { data, error } = await q;
  if (error) throw error;
  const rows = ((data ?? []) as any[]).map((r) => ({ ...r, aliases: Array.isArray(r.aliases) ? r.aliases : [] })) as TerminologyTerm[];
  put(key, rows);
  return rows;
}

/** Lightweight client-side fuzzy match. Suitable for ≤500 rows per scope/section. */
export function rankMatches(query: string, terms: TerminologyTerm[], limit = 8): TerminologyTerm[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return terms.slice(0, limit);
  const scored: Array<{ t: TerminologyTerm; s: number }> = [];
  for (const t of terms) {
    const name = t.name.toLowerCase();
    let s = 0;
    if (name === q) s = 100;
    else if (name.startsWith(q)) s = 80;
    else if (name.includes(q)) s = 60;
    else if (t.code && t.code.toLowerCase().includes(q)) s = 55;
    else if (t.aliases.some((a) => a.toLowerCase().includes(q))) s = 50;
    if (s > 0) scored.push({ t, s });
  }
  scored.sort((a, b) => b.s - a.s || a.t.name.localeCompare(b.t.name));
  return scored.slice(0, limit).map((x) => x.t);
}

/** Build the jsonb payload stored on an integrated record's `preset_tags`. */
export function toPresetTag(t: TerminologyTerm): PresetTag {
  return {
    preset_id: t.id,
    code: t.code ?? null,
    label: t.name,
    section: t.section ?? null,
    scope: t.scope ?? null,
    version: t.version ?? 1,
  };
}