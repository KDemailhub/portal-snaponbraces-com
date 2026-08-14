/**
 * preset-catalog — single accessor for the unified `presets` table.
 *
 * The `presets` table now carries cross-module metadata:
 *  - `code`: short canonical code (CDT D-series, ICD-10, etc.)
 *  - `applicable_modules`: which modules show this preset
 *      (clinical | design | production | dispatch | financial | appointment | expense)
 *  - `mappings`: jsonb of cross-references
 *      { icd10:[], consent_template_id, default_consent_required, lab_service_id,
 *        auto_invoke_on: 'accepted' | 'completed' | 'manual' }
 *  - `parent_id`: lets a treatment template own child procedures
 *
 * Use these helpers everywhere a picker/dropdown sources from presets so the
 * billing source for clinical, lab, expenses, etc. all funnel through one table.
 */
import { supabase } from '@/integrations/supabase/client';

/**
 * Module-level in-memory cache for presets.
 * `presets` is read-heavy (every dropdown/picker) but changes rarely.
 * Cache key = JSON of normalized options. TTL = 5 min.
 * Invalidated proactively via realtime subscription below.
 * Cuts repeated egress dramatically — see docs/wiring-report.md (Pass-8).
 */
const PRESET_TTL_MS = 5 * 60 * 1000;
const presetCache = new Map<string, { at: number; rows: PresetRow[] }>();
let realtimeBound = false;

function cacheKey(opts: ListPresetsOptions): string {
  return JSON.stringify({
    k: opts.kind ?? null,
    m: opts.module ?? null,
    a: opts.activeOnly ?? true,
    p: opts.parentId === undefined ? '__any__' : opts.parentId,
    s: opts.search ?? null,
    l: opts.limit ?? null,
  });
}

export function invalidatePresetCache() {
  presetCache.clear();
}

function ensureRealtimeInvalidation() {
  if (realtimeBound) return;
  realtimeBound = true;
  try {
    supabase
      .channel('presets-cache-invalidate')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'presets' }, () => invalidatePresetCache())
      .subscribe();
  } catch {
    /* realtime is best-effort; TTL still bounds staleness */
  }
}
export type PresetKind =
  | 'procedure'
  | 'service'
  | 'treatment'
  | 'fee'
  | 'item'
  | 'expense'
  | 'discount'
  | 'tax'
  | 'icd10'
  | 'finding'
  | 'material'
  | 'consent_template'
  | 'request_type'
  | 'tag'
  | 'plan_template'
  | 'email_template'
  | 'case'
  | 'dental'
  | 'orthodontic';

export type PresetModule =
  | 'clinical'
  | 'design'
  | 'production'
  | 'dispatch'
  | 'financial'
  | 'appointment'
  | 'expense';

export interface PresetMappings {
  icd10?: string[];
  consent_template_id?: string;
  default_consent_required?: boolean;
  lab_service_id?: string;
}

export interface PresetRow {
  id: string;
  name: string;
  type: PresetKind | string;
  category: string | null;
  subcategory: string | null;
  code: string | null;
  description: string | null;
  unit_price: number | null;
  unit: string | null;
  fee_usd: number | null;
  tax_rate: number | null;
  discount_type: string | null;
  discount_value: number | null;
  applicable_modules: PresetModule[];
  mappings: PresetMappings;
  parent_id: string | null;
  active: boolean;
  applies_to: unknown;
  fields: unknown;
}

export interface ListPresetsOptions {
  kind?: PresetKind | PresetKind[];
  module?: PresetModule;
  search?: string;
  activeOnly?: boolean;
  parentId?: string | null;
  limit?: number;
}

/**
 * Normalize JSONB columns whose shape varies in the DB. Some `presets.fields`
 * rows are stored as objects (legacy/manual seeds) instead of arrays, which
 * would crash any consumer calling `.forEach` on them. Coerce to `[]` so the
 * shape is consistent everywhere downstream.
 */
function normalizePresetRow(row: any): any {
  if (!row) return row;
  if (!Array.isArray(row.fields)) row.fields = [];
  if (!Array.isArray(row.applicable_modules)) row.applicable_modules = [];
  return row;
}

/** Fetch presets filtered by kind / module / search. */
export async function listPresets(opts: ListPresetsOptions = {}): Promise<PresetRow[]> {
  ensureRealtimeInvalidation();
  const key = cacheKey(opts);
  const hit = presetCache.get(key);
  if (hit && Date.now() - hit.at < PRESET_TTL_MS) return hit.rows;

  let q = supabase.from('presets').select('*').eq('is_deleted', false);
  if (opts.activeOnly !== false) q = q.eq('active', true);
  if (opts.kind) {
    if (Array.isArray(opts.kind)) q = q.in('type', opts.kind);
    else q = q.eq('type', opts.kind);
  }
  if (opts.module) q = q.contains('applicable_modules', [opts.module]);
  if (opts.parentId !== undefined) {
    if (opts.parentId === null) q = q.is('parent_id', null);
    else q = q.eq('parent_id', opts.parentId);
  }
  if (opts.search) q = q.or(`name.ilike.%${opts.search}%,code.ilike.%${opts.search}%`);
  q = q.order('category', { ascending: true }).order('name', { ascending: true });
  // Safety cap — presets is bounded (~1k) but enforce a ceiling so
  // an accidental unfiltered call cannot balloon egress.
  q = q.limit(opts.limit ?? 1000);
  const { data, error } = await q;
  if (error) throw error;
  const rows = ((data ?? []) as any[]).map(normalizePresetRow) as unknown as PresetRow[];
  presetCache.set(key, { at: Date.now(), rows });
  return rows;
}

/** Look up one preset by its code (CDT, ICD-10). Returns null if missing. */
export async function getPresetByCode(code: string, kind?: PresetKind): Promise<PresetRow | null> {
  let q = supabase.from('presets').select('*').eq('is_deleted', false).eq('code', code).limit(1);
  if (kind) q = q.eq('type', kind);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  return data ? (normalizePresetRow(data as any) as unknown as PresetRow) : null;
}

/** Get fee for a procedure code (used by plan/proposal autofill). */
export async function getDefaultFee(code: string): Promise<number | null> {
  const row = await getPresetByCode(code, 'procedure');
  return row?.unit_price ?? null;
}

/** Convenience: shape a preset row into an invoice-line draft. */
export function presetToInvoiceLine(p: PresetRow, qty = 1) {
  return {
    preset_id: p.id,
    code: p.code ?? null,
    description: p.name,
    qty,
    unit_price: Number(p.unit_price ?? p.fee_usd ?? 0),
    amount: Number(p.unit_price ?? p.fee_usd ?? 0) * qty,
    tax_rate: p.tax_rate ?? null,
  };
}
