/**
 * Canonical Case-Request Services catalogue (USD).
 *
 * Sourced from Services.xlsx (deduped: 3× DMLS → 1, dropped empty/NaN row and
 * the typo row `edukD`). This is the master list that drives the
 * "Services" (request_type) tab. Clinic Procedures (CDT), ICD-10, taxes,
 * discounts, and clinical fees are NOT touched by this list.
 */
import { supabase } from '@/integrations/supabase/client';

export interface CaseRequestService {
  name: string;
  fee_usd: number;
  /** Optional canonical short code for matching against existing rows. */
  short?: string;
}

export const CASE_REQUEST_SERVICES: CaseRequestService[] = [
  { name: 'Single arch Aligner Plan',                                                                                  fee_usd: 100 },
  { name: 'Both Arches Aligner Plan',                                                                                  fee_usd: 150 },
  { name: 'Refinement',                                                                                                fee_usd: 25 },
  { name: 'Reboot',                                                                                                    fee_usd: 50 },
  { name: 'Orthodontic Cephalometric and Photographic Analysis',                                                       fee_usd: 15 },
  { name: 'Orthodontic Model Analysis',                                                                                fee_usd: 15 },
  { name: 'Orthodontic Diagnosis Package (Ceph + Photo + Model, free provisional plan)',                               fee_usd: 30 },
  { name: 'Orthodontic Diagnosis Package / 3D simulation (incl. case discussion)',                                     fee_usd: 45 },
  { name: 'Orthodontic Appliance Design A (IDB trays, VTO positioners, splints dual arch)',                            fee_usd: 90 },
  { name: 'Orthodontic Appliance Design B (Twin Block / similar appliance)',                                           fee_usd: 75 },
  { name: 'Orthodontic Appliance Design C (palatal arches / expanders / nance / lingual arch / single-arch splints, per arch)', fee_usd: 30 },
  { name: 'Make Aligner 0.6 + 0.75 mm / model / 2 trays',                                                              fee_usd: 17 },
  { name: 'Make Aligner 0.5 + 0.6 + 0.75 mm / model / 3 trays',                                                        fee_usd: 20 },
  { name: 'Make 0.75 mm tray / model PET',                                                                             fee_usd: 14 },
  { name: 'Make Aligner copolymer / layered — 1 aligner / model',                                                      fee_usd: 17.5 },
  { name: 'Self Ligating Brackets (6-6)',                                                                              fee_usd: 30 },
  { name: 'Zr design',                                                                                                 fee_usd: 25.5 },
  { name: 'Zr design Premium Plus',                                                                                    fee_usd: 37 },
  { name: 'DMLS',                                                                                                      fee_usd: 17 },
  { name: 'PFT Titanium bridge design',                                                                                fee_usd: 29 },
  { name: 'Veneers',                                                                                                   fee_usd: 28 },
  { name: 'Case Discussion',                                                                                           fee_usd: 15 },
];

/**
 * Replace the user's case-request services with the canonical catalogue.
 * Preserves links (unit → Work Order, description → Plan Preset) by name when
 * the existing row's name matches a catalogue entry.
 */
export async function syncCaseRequestServices(userId: string): Promise<{ inserted: number; deleted: number }> {
  // 1. Pull existing request_type rows so we can preserve link metadata by name.
  const { data: existing } = await supabase
    .from('presets')
    .select('id, name, unit, description, category, type, user_id')
    .eq('category', 'request_type')
    .eq('user_id', userId);

  const byName = new Map<string, { unit?: string | null; description?: string | null }>();
  (existing || []).forEach((r: any) => {
    byName.set(normalizeName(r.name), { unit: r.unit, description: r.description });
  });

  // 2. Wipe existing request_type rows for this user.
  const deleted = (existing || []).length;
  if (deleted > 0) {
    await supabase.from('presets').delete().eq('category', 'request_type').eq('user_id', userId);
  }

  // 3. Insert canonical catalogue, re-attaching links where the name matched.
  const rows = CASE_REQUEST_SERVICES.map(s => {
    const prev = byName.get(normalizeName(s.name));
    return {
      name: s.name,
      fee_usd: s.fee_usd,
      type: 'case',
      category: 'request_type',
      user_id: userId,
      unit: prev?.unit ?? null,
      description: prev?.description ?? null,
    };
  });

  const { error } = await supabase.from('presets').insert(rows as any);
  if (error) throw error;
  return { inserted: rows.length, deleted };
}

function normalizeName(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Detect cross-category catalogue conflicts.
 * Returns groups of presets that share a normalized name across different
 * categories where double-billing is plausible (request_type vs fee/item/work_order).
 * Clinic Procedures (category='procedure', type='procedure') are excluded.
 */
export interface PresetConflictGroup {
  key: string;
  display: string;
  items: { id: string; name: string; category: string; fee_usd?: number; unit_price?: number }[];
}

export function detectPresetConflicts(presets: Array<{ id: string; name: string; category: string; type?: string; fee_usd?: number; unit_price?: number }>): PresetConflictGroup[] {
  const RELEVANT = new Set(['request_type', 'fee', 'item', 'work_order']);
  const buckets = new Map<string, PresetConflictGroup>();
  for (const p of presets) {
    if (!p.name || !p.category) continue;
    if (p.type === 'procedure' || p.category === 'procedure' || p.category === 'icd10') continue;
    if (!RELEVANT.has(p.category)) continue;
    const k = normalizeName(p.name);
    if (!k) continue;
    if (!buckets.has(k)) buckets.set(k, { key: k, display: p.name, items: [] });
    buckets.get(k)!.items.push({ id: p.id, name: p.name, category: p.category, fee_usd: p.fee_usd, unit_price: p.unit_price });
  }
  return Array.from(buckets.values()).filter(g => {
    const cats = new Set(g.items.map(i => i.category));
    return cats.size > 1;
  });
}