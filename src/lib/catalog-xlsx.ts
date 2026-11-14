/**
 * catalog-xlsx — bulk export / import helpers for ALL workspace catalogs.
 *
 * Architecture: a single CATALOG REGISTRY defines every bulkable kind
 * (clinical, financial, operational, inventory, consent). Each entry knows
 * its sheet name, source table, key column, read filter, write defaults,
 * column mapping, and validator. Export, import, preview, conflict resolution
 * and audit logging are all driven by this registry — adding a new catalog
 * later means adding ONE entry, nothing else.
 *
 * Why a registry? The legacy exporter filtered `presets.type` for every kind,
 * but the app actually stores Fees / Items / Expense Items / Request Types /
 * Tags / Taxes / Discounts / Plan Presets / Work-Order Presets as
 * `type='case'` with the discriminator on `category`. That mismatch caused
 * empty sheets on download — the registry collapses both axes into one
 * canonical mapping so download = exactly what the app shows.
 */
import { supabase } from '@/integrations/supabase/client';
import { SPECIALTY_CODES } from '@/lib/specialty-colors';
import * as XLSX from 'xlsx';

export async function loadSheetJs() { return XLSX; }

// ────────────────────────────────────────────────────────────────────────────
// Catalog registry
// ────────────────────────────────────────────────────────────────────────────

export type CatalogKind =
  | 'icd10' | 'procedure' | 'service'
  | 'fee' | 'tax' | 'discount'
  | 'request_type' | 'work_order' | 'plan_preset'
  | 'expense_item' | 'tag'
  | 'item' | 'consent' | 'procedure_bom'
  | 'organisation' | 'record' | 'circle' | 'lexicon';

/** Normalised row that travels between sheet, validator, and writer. */
export interface CatalogRow {
  kind: CatalogKind;
  /** Key value used to match existing DB rows (code or name depending on kind). */
  key: string;
  /** Raw column values keyed by sheet column name. */
  data: Record<string, any>;
}

interface CatalogKindDef {
  kind: CatalogKind;
  sheet: string;
  /** Column users key on (always the FIRST column of the sheet). */
  keyCol: string;
  /** Sheet column order. */
  cols: string[];
  /** Source table for read/write. */
  table: 'presets' | 'inventory_items' | 'consent_templates'
    | 'organisations' | 'settings_entities' | 'circles' | 'kb_lexicon';
  /** Read filter (column → value or array). */
  readFilter: Record<string, string | string[]>;
  /** Defaults merged into every write (type, category, etc.). */
  writeDefaults: Record<string, any>;
  /** Human-readable description for the reference card. */
  summary: string;
  notes?: string;
  /** Convert a DB row into the sheet column dict. */
  toSheet: (db: any) => Record<string, any>;
  /** Convert sheet column dict → payload for INSERT/UPDATE on `table`. */
  toPayload: (row: Record<string, any>) => Record<string, any>;
  /** Per-row validator. Returns reason string when invalid. */
  validate?: (row: Record<string, any>, knownCodes: Set<string>) => string | null;
}

const SPECIALTY_SET = new Set<string>(SPECIALTY_CODES as readonly string[]);

/** Boolean coercion that defaults TRUE so blank `active` cells mean "active". */
const toBool = (v: any): boolean => {
  if (v === undefined || v === null || v === '') return true;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return /^(true|1|yes|y)$/i.test(v.trim());
  return true;
};
const toNum = (v: any): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
};
const txt = (v: any): string => (v == null ? '' : String(v));

/** Serialize a FormBuilder sections-or-fields array for an Excel cell. */
function serializeFields(fields: any): string {
  if (!fields) return '';
  if (Array.isArray(fields) && fields.length === 0) return '';
  try { return JSON.stringify(fields); } catch { return ''; }
}

/** Parse the optional `fields_json` Excel column back into a JSON array.
 *  Returns `{}` when blank so callers can spread it without writing the column,
 *  or `{ fields: <array> }` when present. Invalid JSON is silently ignored. */
function parseFieldsJson(value: any): { fields?: any } {
  if (value == null || value === '') return {};
  if (Array.isArray(value)) return { fields: value };
  if (typeof value !== 'string') return {};
  const s = value.trim();
  if (!s) return {};
  try {
    const parsed = JSON.parse(s);
    if (Array.isArray(parsed)) return { fields: parsed };
    return {};
  } catch {
    return {};
  }
}

/** Build a presets payload from common sheet columns. */
function presetPayloadBase(row: Record<string, any>, defaults: Record<string, any>): Record<string, any> {
  const payload: any = {
    ...defaults,
    code: row.code ? String(row.code).trim() : null,
    name: txt(row.name).trim(),
    description: row.description ? String(row.description) : null,
    unit_price: toNum(row.unit_price ?? row.fee_usd),
    tax_rate: toNum(row.tax_rate),
    unit: row.unit ? String(row.unit) : null,
    active: toBool(row.active),
  };
  if (row.specialty_group) payload.specialty_group = String(row.specialty_group).trim();
  if (row.category) payload.category = String(row.category).trim();
  if (row.linked_code) payload.mappings = { linked_code: String(row.linked_code).trim() };
  return payload;
}

export const CATALOG_REGISTRY: Record<CatalogKind, CatalogKindDef> = {
  icd10: {
    kind: 'icd10', sheet: 'ICD10_Findings', keyCol: 'code',
    cols: ['code','name','specialty_group','description','active'],
    table: 'presets', readFilter: { type: 'icd10' }, writeDefaults: { type: 'icd10' },
    summary: 'ICD-10 diagnoses powering the Findings picker. specialty_group colour-codes the chart.',
    notes: 'specialty_group must be one of the codes listed in the Overview tab.',
    toSheet: (p) => ({ code: p.code || '', name: p.name || '', specialty_group: p.specialty_group || '', description: p.description || '', active: p.active !== false }),
    toPayload: (r) => presetPayloadBase(r, { type: 'icd10' }),
    validate: (r) => r.specialty_group && !SPECIALTY_SET.has(String(r.specialty_group).trim()) ? `unknown specialty_group "${r.specialty_group}"` : null,
  },
  procedure: {
    kind: 'procedure', sheet: 'CDT_Procedures', keyCol: 'code',
    cols: ['code','name','specialty_group','description','unit_price','tax_rate','linked_code','active'],
    table: 'presets', readFilter: { type: 'procedure' }, writeDefaults: { type: 'procedure' },
    summary: 'CDT procedures used by plans, execution and billing. unit_price is the default fee.',
    notes: 'linked_code (optional) is the Service code this procedure rolls up to for billing.',
    toSheet: (p) => ({ code: p.code || '', name: p.name || '', specialty_group: p.specialty_group || '', description: p.description || '', unit_price: p.unit_price ?? p.fee_usd ?? '', tax_rate: p.tax_rate ?? '', linked_code: p.mappings?.linked_code || '', active: p.active !== false }),
    toPayload: (r) => presetPayloadBase(r, { type: 'procedure' }),
    validate: (r, known) => {
      if (r.specialty_group && !SPECIALTY_SET.has(String(r.specialty_group).trim())) return `unknown specialty_group "${r.specialty_group}"`;
      if (r.linked_code && !known.has(String(r.linked_code).trim())) return `linked_code "${r.linked_code}" not found`;
      return null;
    },
  },
  service: {
    kind: 'service', sheet: 'Services', keyCol: 'code',
    cols: ['code','name','category','unit','unit_price','tax_rate','linked_code','active'],
    table: 'presets', readFilter: { type: 'service' }, writeDefaults: { type: 'service' },
    summary: 'Sellable services on invoices. linked_code links a service to a procedure for auto-fee.',
    toSheet: (p) => ({ code: p.code || '', name: p.name || '', category: p.category || '', unit: p.unit || '', unit_price: p.unit_price ?? '', tax_rate: p.tax_rate ?? '', linked_code: p.mappings?.linked_code || '', active: p.active !== false }),
    toPayload: (r) => presetPayloadBase(r, { type: 'service' }),
    validate: (r, known) => r.linked_code && !known.has(String(r.linked_code).trim()) ? `linked_code "${r.linked_code}" not found` : null,
  },
  fee: {
    kind: 'fee', sheet: 'Fees', keyCol: 'code',
    cols: ['code','name','linked_code','unit_price','tax_rate','active'],
    table: 'presets', readFilter: { type: 'case', category: 'fee' }, writeDefaults: { type: 'case', category: 'fee' },
    summary: 'Standalone fee / price-list rows (e.g. teleconsult, consumable surcharge).',
    toSheet: (p) => ({ code: p.code || '', name: p.name || '', linked_code: p.mappings?.linked_code || '', unit_price: p.unit_price ?? p.fee_usd ?? '', tax_rate: p.tax_rate ?? '', active: p.active !== false }),
    toPayload: (r) => presetPayloadBase(r, { type: 'case', category: 'fee' }),
    validate: (r, known) => r.linked_code && !known.has(String(r.linked_code).trim()) ? `linked_code "${r.linked_code}" not found` : null,
  },
  tax: {
    kind: 'tax', sheet: 'Taxes', keyCol: 'code',
    cols: ['code','name','tax_rate','active'],
    table: 'presets', readFilter: { type: 'case', category: 'tax' }, writeDefaults: { type: 'case', category: 'tax' },
    summary: 'Tax presets applied to invoice lines (GST, VAT, etc.).',
    toSheet: (p) => ({ code: p.code || '', name: p.name || '', tax_rate: p.tax_rate ?? '', active: p.active !== false }),
    toPayload: (r) => presetPayloadBase(r, { type: 'case', category: 'tax' }),
  },
  discount: {
    kind: 'discount', sheet: 'Discounts', keyCol: 'code',
    cols: ['code','name','discount_type','discount_value','active'],
    table: 'presets', readFilter: { type: 'case', category: 'discount' }, writeDefaults: { type: 'case', category: 'discount' },
    summary: 'Discount presets selectable on invoices.',
    toSheet: (p) => ({ code: p.code || '', name: p.name || '', discount_type: p.discount_type || '', discount_value: p.discount_value ?? '', active: p.active !== false }),
    toPayload: (r) => ({ ...presetPayloadBase(r, { type: 'case', category: 'discount' }), discount_type: r.discount_type ? String(r.discount_type).trim() : null, discount_value: toNum(r.discount_value) }),
  },
  request_type: {
    kind: 'request_type', sheet: 'Request_Types', keyCol: 'name',
    cols: ['name','code','category','unit_price','active','fields_json'],
    table: 'presets', readFilter: { category: 'request_type' }, writeDefaults: { type: 'case', category: 'request_type' },
    summary: 'Case-request templates. Drives the New Case form and default routing.',
    notes: 'fields_json (optional) is the JSON form-builder structure (sections + elements). Leave blank to keep existing.',
    toSheet: (p) => ({ name: p.name || '', code: p.code || '', category: p.category || 'request_type', unit_price: p.unit_price ?? p.fee_usd ?? '', active: p.active !== false, fields_json: serializeFields(p.fields) }),
    toPayload: (r) => ({ ...presetPayloadBase(r, { type: 'case', category: 'request_type' }), ...parseFieldsJson(r.fields_json) }),
  },
  work_order: {
    kind: 'work_order', sheet: 'Work_Order_Presets', keyCol: 'name',
    cols: ['name','code','description','active','fields_json'],
    table: 'presets', readFilter: { type: 'case', category: 'work_order' }, writeDefaults: { type: 'case', category: 'work_order' },
    summary: 'Work-order templates linkable from request types (lab side).',
    notes: 'fields_json (optional) carries the form-builder structure for this work order.',
    toSheet: (p) => ({ name: p.name || '', code: p.code || '', description: p.description || '', active: p.active !== false, fields_json: serializeFields(p.fields) }),
    toPayload: (r) => ({ ...presetPayloadBase(r, { type: 'case', category: 'work_order' }), ...parseFieldsJson(r.fields_json) }),
  },
  plan_preset: {
    kind: 'plan_preset', sheet: 'Plan_Presets', keyCol: 'name',
    cols: ['name','code','description','active','fields_json'],
    table: 'presets', readFilter: { type: 'case', category: 'plan_preset' }, writeDefaults: { type: 'case', category: 'plan_preset' },
    summary: 'Treatment-plan templates used by clinicians to start a new plan.',
    notes: 'fields_json carries the renamable sections + elements (FormBuilder shape).',
    toSheet: (p) => ({ name: p.name || '', code: p.code || '', description: p.description || '', active: p.active !== false, fields_json: serializeFields(p.fields) }),
    toPayload: (r) => ({ ...presetPayloadBase(r, { type: 'case', category: 'plan_preset' }), ...parseFieldsJson(r.fields_json) }),
  },
  expense_item: {
    kind: 'expense_item', sheet: 'Expense_Items', keyCol: 'name',
    cols: ['name','code','category','active'],
    table: 'presets', readFilter: { type: 'case', category: 'expense_item' }, writeDefaults: { type: 'case', category: 'expense_item' },
    summary: 'Categories for expense entries (rent, salaries, supplies, etc.).',
    toSheet: (p) => ({ name: p.name || '', code: p.code || '', category: p.category || '', active: p.active !== false }),
    toPayload: (r) => presetPayloadBase(r, { type: 'case', category: 'expense_item' }),
  },
  tag: {
    kind: 'tag', sheet: 'Tags', keyCol: 'name',
    cols: ['name','scope','active'],
    table: 'presets', readFilter: { type: 'case', category: 'tag' }, writeDefaults: { type: 'case', category: 'tag' },
    summary: 'Workspace tag presets for cases / patients / jobs / plans.',
    notes: 'scope must be case, patient, job or plan. Stored in the preset description column.',
    toSheet: (p) => ({ name: p.name || '', scope: p.description || 'case', active: p.active !== false }),
    toPayload: (r) => ({ ...presetPayloadBase(r, { type: 'case', category: 'tag' }), description: r.scope ? String(r.scope).trim() : 'case' }),
    validate: (r) => r.scope && !['case','patient','job','plan'].includes(String(r.scope).trim()) ? 'tag scope must be case / patient / job / plan' : null,
  },
  item: {
    kind: 'item', sheet: 'Inventory_Items', keyCol: 'name',
    cols: ['name','category','unit','cost_per_unit','current_stock','min_stock','supplier','notes','active'],
    table: 'inventory_items', readFilter: {}, writeDefaults: {},
    summary: 'Stock-keeping items used by inventory, lots and expense lines.',
    notes: 'Inventory items are keyed by `name` (no code column on this table).',
    toSheet: (p) => ({ name: p.name || '', category: p.category || '', unit: p.unit || '', cost_per_unit: p.cost_per_unit ?? '', current_stock: p.current_stock ?? 0, min_stock: p.min_stock ?? 0, supplier: p.supplier || '', notes: p.notes || '', active: p.is_deleted !== true }),
    toPayload: (r) => ({
      name: txt(r.name).trim(),
      category: r.category ? String(r.category) : null,
      unit: r.unit ? String(r.unit) : null,
      cost_per_unit: toNum(r.cost_per_unit),
      current_stock: toNum(r.current_stock) ?? 0,
      min_stock: toNum(r.min_stock) ?? 0,
      supplier: r.supplier ? String(r.supplier) : null,
      notes: r.notes ? String(r.notes) : null,
      is_deleted: !toBool(r.active),
    }),
  },
  consent: {
    kind: 'consent', sheet: 'Consent_Templates', keyCol: 'name',
    cols: ['name','category','body_html','active','fields_json'],
    table: 'consent_templates', readFilter: {}, writeDefaults: {},
    summary: 'Printable consent forms. body_html is the full HTML body; placeholders are resolved at print time.',
    notes: 'fields_json (optional) carries the structured consent form (sections + signature element). Tokens supported: {{patient_name}}, {{patient_age}}, {{patient_gender}}, {{patient_dob}}, {{patient_phone}}, {{doctor_name}}, {{clinic_name}}, {{clinic_address}}, {{clinic_phone}}, {{procedure_list}}, {{tooth_numbers}}, {{plan_name}}, {{total_estimate}}, {{print_date}}, {{print_time}}, {{printed_by}}, {{today}}.',
    toSheet: (t) => ({ name: t.name || '', category: t.category || 'general', body_html: t.body_html || '', active: t.is_active !== false, fields_json: serializeFields((t as any).fields) }),
    toPayload: (r) => {
      const base: any = { name: txt(r.name).trim(), category: r.category ? String(r.category) : 'general', body_html: r.body_html ? String(r.body_html) : '', is_active: toBool(r.active) };
      const parsed = parseFieldsJson(r.fields_json);
      if (parsed.fields !== undefined) base.fields = parsed.fields;
      return base;
    },
  },
  // procedure_bom is a SYNTHETIC kind: it expands `presets.mappings.bom` into
  // one sheet row per (procedure, inventory item) line and rebuilds the jsonb
  // array on import. The generic readKind/applyImport code paths skip it —
  // see exportCatalog / parseCatalogWorkbook / applyImport for the BOM branch.
  procedure_bom: {
    kind: 'procedure_bom', sheet: 'Procedure_BOM', keyCol: 'procedure_code',
    cols: ['procedure_code','item_name','qty','notes','active'],
    table: 'presets', readFilter: { type: 'procedure' }, writeDefaults: { type: 'procedure' },
    summary: 'Bill-of-Materials links — one row per (procedure, inventory item, qty). Decimals supported for sub-unit consumption.',
    notes: 'procedure_code must match a CDT_Procedures row. item_name must match an Inventory_Items row. qty must be a positive number.',
    toSheet: () => ({}), // unused — handled in exportCatalog
    toPayload: () => ({}), // unused — handled in applyImport
  },
  // ── Workspace sheets ──────────────────────────────────────────────────────
  // These are not clinical catalogues but they round-trip the same way, so one
  // workbook can carry the whole workspace: who you work with and how they are
  // grouped. Logins, roles and project data are deliberately NOT writable here.
  organisation: {
    kind: 'organisation', sheet: 'Organisations', keyCol: 'name',
    cols: ['name','kind','slug','credit_expiry_months'],
    table: 'organisations', readFilter: {}, writeDefaults: {},
    summary: 'Organisations (tenants) the workspace serves. kind = clinic / lab / company.',
    notes: 'Deleting an organisation from here is blocked while records or projects still point at it.',
    toSheet: (o) => ({ name: o.name || '', kind: o.kind || 'clinic', slug: o.slug || '', credit_expiry_months: o.credit_expiry_months ?? 12 }),
    toPayload: (r) => ({
      name: txt(r.name).trim(),
      kind: r.kind ? String(r.kind).trim() : 'clinic',
      slug: r.slug ? String(r.slug).trim() : null,
      credit_expiry_months: toNum(r.credit_expiry_months) ?? 12,
    }),
    validate: (r) => !txt(r.name).trim() ? 'name is required' : null,
  },
  record: {
    kind: 'record', sheet: 'Records', keyCol: 'entity_name',
    cols: ['entity_name','entity_type','entity_code','contact_person','email','phone','city','state','country','gst_number','notes','active'],
    table: 'settings_entities', readFilter: {}, writeDefaults: {},
    summary: 'Records: clinics, doctors, labs, companies and vendors — people and firms you work with, with or without a login.',
    notes: 'entity_type must be one of clinic / doctor / lab / company / vendor. active = FALSE archives the record.',
    toSheet: (e) => ({
      entity_name: e.entity_name || '', entity_type: e.entity_type || '', entity_code: e.entity_code || '',
      contact_person: e.contact_person || '', email: e.email || '', phone: e.phone || '',
      city: e.city || '', state: e.state || '', country: e.country || '',
      gst_number: e.gst_number || '', notes: e.notes || '', active: e.is_deleted !== true,
    }),
    toPayload: (r) => ({
      entity_name: txt(r.entity_name).trim(),
      entity_type: r.entity_type ? String(r.entity_type).trim().toLowerCase() : 'clinic',
      entity_code: r.entity_code ? String(r.entity_code).trim() : null,
      contact_person: r.contact_person ? String(r.contact_person).trim() : null,
      email: r.email ? String(r.email).trim().toLowerCase() : null,
      phone: r.phone ? String(r.phone).trim() : null,
      city: r.city ? String(r.city).trim() : null,
      state: r.state ? String(r.state).trim() : null,
      country: r.country ? String(r.country).trim() : null,
      gst_number: r.gst_number ? String(r.gst_number).trim() : null,
      notes: r.notes ? String(r.notes) : null,
      is_vendor: String(r.entity_type ?? '').trim().toLowerCase() === 'vendor',
      is_deleted: !toBool(r.active),
    }),
    validate: (r) => {
      if (!txt(r.entity_name).trim()) return 'entity_name is required';
      const t = String(r.entity_type ?? '').trim().toLowerCase();
      if (t && !['clinic','doctor','lab','company','vendor'].includes(t)) return `unknown entity_type "${r.entity_type}"`;
      const e = String(r.email ?? '').trim();
      if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return `invalid email "${e}"`;
      return null;
    },
  },
  circle: {
    kind: 'circle', sheet: 'Groups', keyCol: 'name',
    cols: ['name','kind','description','active'],
    table: 'circles', readFilter: {}, writeDefaults: {},
    summary: 'Groups bring people and projects together so a whole team sees the same work. Membership itself is managed in the app.',
    notes: 'New Groups are created under the default organisation. System Groups are exported for reference but should not be renamed.',
    toSheet: (c) => ({ name: c.name || '', kind: c.kind || 'custom', description: c.description || '', active: c.is_deleted !== true }),
    toPayload: (r) => ({
      name: txt(r.name).trim(),
      kind: r.kind ? String(r.kind).trim() : 'custom',
      description: r.description ? String(r.description) : null,
      is_deleted: !toBool(r.active),
      ...(DEFAULT_ORG_ID ? { org_id: DEFAULT_ORG_ID } : {}),
    }),
    validate: (r) => !txt(r.name).trim() ? 'name is required' : null,
  },
  lexicon: {
    kind: 'lexicon', sheet: 'Lexicon', keyCol: 'term',
    cols: ['term','category','spoken_variants','note','scope','active'],
    table: 'kb_lexicon', readFilter: {}, writeDefaults: {},
    summary: 'Dictation and search vocabulary — the words the app should recognise, with the ways people say them.',
    notes: 'spoken_variants is a comma-separated list. scope = global or a module name.',
    toSheet: (l) => ({
      term: l.term || '', category: l.category || 'general',
      spoken_variants: Array.isArray(l.spoken_variants) ? l.spoken_variants.join(', ') : '',
      note: l.note || '', scope: l.scope || 'global', active: l.active !== false,
    }),
    toPayload: (r) => ({
      term: txt(r.term).trim(),
      category: r.category ? String(r.category).trim() : 'general',
      spoken_variants: csvToArray(r.spoken_variants),
      note: r.note ? String(r.note) : null,
      scope: r.scope ? String(r.scope).trim() : 'global',
      active: toBool(r.active),
    }),
    validate: (r) => !txt(r.term).trim() ? 'term is required' : null,
  },
};

/**
 * Circles always belong to an organisation. Bulk sheets do not ask for it —
 * new Circles join the workspace's default organisation, which is resolved
 * once per import/export run and cached here.
 */
let DEFAULT_ORG_ID: string | null = null;
/** Forget the cached organisation, e.g. after an import creates the first one. */
export function resetDefaultOrgCache() { DEFAULT_ORG_ID = null; }
export async function resolveDefaultOrgId(): Promise<string | null> {
  if (DEFAULT_ORG_ID) return DEFAULT_ORG_ID;
  const sb: any = supabase;
  const { data } = await sb.from('organisations').select('id, is_default, created_at')
    .order('is_default', { ascending: false }).order('created_at', { ascending: true }).limit(1);
  DEFAULT_ORG_ID = data?.[0]?.id ?? null;
  return DEFAULT_ORG_ID;
}

const csvToArray = (v: any): string[] =>
  String(v ?? '').split(/[,;|]/).map((x) => x.trim()).filter(Boolean);

export const CATALOG_KINDS = Object.keys(CATALOG_REGISTRY) as CatalogKind[];

/** Public sheet-name map (preserved for backwards compatibility). */
export const SHEET_NAMES = Object.fromEntries(
  CATALOG_KINDS.map((k) => [k, CATALOG_REGISTRY[k].sheet])
) as Record<CatalogKind, string> & { readme: string };
(SHEET_NAMES as any).readme = '_README';

export interface ConflictDecision { action: 'replace' | 'keep' | 'skip' }

export interface ImportPreviewRow {
  kind: CatalogKind;
  /** key value (code or name) — used as the row identity. */
  code: string;
  status: 'new' | 'update' | 'unchanged' | 'conflict' | 'invalid' | 'delete';
  incoming: CatalogRow;
  existingId?: string;
  reason?: string;
}

/** Read live rows for a single catalog kind from its source table. */
async function readKind(def: CatalogKindDef): Promise<any[]> {
  const sb: any = supabase;
  let q: any = sb.from(def.table).select('*').limit(10000);
  // Tables with a soft-delete flag are exported including archived rows for
  // Records and Circles (their `active` column carries the state), while
  // catalogue tables hide deleted rows entirely.
  if (def.table === 'presets' || def.table === 'inventory_items') q = q.eq('is_deleted', false);
  for (const [col, val] of Object.entries(def.readFilter)) {
    q = Array.isArray(val) ? q.in(col, val) : q.eq(col, val);
  }
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

/** Build the workbook from live data and trigger a download. */
export async function exportCatalog(filename = 'clinical-catalog.xlsx'): Promise<void> {
  const X = XLSX;
  await resolveDefaultOrgId();
  const wb = X.utils.book_new();

  // Read every kind in parallel.
  const reads = await Promise.all(CATALOG_KINDS.map(async (k) => {
    const def = CATALOG_REGISTRY[k];
    if (k === 'procedure_bom') return { def, rows: [] };
    try { return { def, rows: await readKind(def) }; }
    catch (e) { console.warn(`[catalog] read ${k} failed`, e); return { def, rows: [] }; }
  }));

  for (const { def, rows } of reads) {
    if (def.kind === 'procedure_bom') continue; // handled below
    // Prepend stable-id + delete-flag columns so renames don't create dupes
    // and rows can be hard-deleted simply by setting __delete=TRUE.
    const headerCols = ['__id', '__delete', ...def.cols];
    const sheetRows: any[][] = [headerCols];
    rows.forEach((r) => {
      const dict = def.toSheet(r);
      sheetRows.push([r.id || '', '', ...def.cols.map((c) => dict[c] ?? '')]);
    });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(sheetRows), def.sheet);
  }

  // Procedure_BOM — fan out presets.mappings.bom into one row per (proc,item)
  {
    const def = CATALOG_REGISTRY.procedure_bom;
    const headerCols = ['__id', '__delete', ...def.cols];
    const sheetRows: any[][] = [headerCols];
    const [{ data: procs }, { data: items }] = await Promise.all([
      (supabase as any).from('presets').select('id,code,name,mappings').eq('type', 'procedure').eq('is_deleted', false).limit(10000),
      (supabase as any).from('inventory_items').select('id,name').eq('is_deleted', false).limit(10000),
    ]);
    const itemById = new Map<string, string>((items || []).map((i: any) => [i.id, i.name]));
    (procs || []).forEach((p: any) => {
      const bom = Array.isArray(p.mappings?.bom) ? p.mappings.bom : [];
      bom.forEach((line: any) => {
        const itemName = itemById.get(line.inventory_item_id) || '';
        sheetRows.push([
          `${p.id}:${line.inventory_item_id || ''}`,
          '',
          p.code || '',
          itemName,
          line.qty ?? '',
          line.notes || '',
          true,
        ]);
      });
    });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(sheetRows), def.sheet);
  }

  // README
  const readme: any[][] = [
    ['Workspace Catalog Template'],
    ['Edit the sheets below and upload to Admin → Catalogs → Upload XLSX.'],
    ['One workbook covers every bulk-managed catalog. Sheets you do not edit are ignored.'],
    [''],
    ['Conventions'],
    ['  • __id (hidden column) is the DB row id. Leave it alone to update the same row, even if you rename the key.'],
    ['  • __delete = TRUE on a row → that row is HARD-DELETED on upload. Audit-logged.'],
    ['  • The first content column (code or name) is the human key for new rows.'],
    ['  • Booleans accept TRUE / FALSE / 1 / 0. Blank `active` = TRUE.'],
    ['  • Blank cells leave the existing column value untouched.'],
    ['  • Duplicate keys within an upload: last row wins (warning surfaced).'],
    ['  • Conflicts vs the DB: Keep / Replace / Skip dialog on upload.'],
    ['  • Rename safely: edit the code/name cell but keep __id. The DB row updates in place,'],
    ['    so invoices, plans and production jobs that reference it keep working.'],
    [''],
    ['Sheets in this workbook'],
    ...CATALOG_KINDS.map((k) => [`  • ${CATALOG_REGISTRY[k].sheet}  —  key: ${CATALOG_REGISTRY[k].keyCol}  —  ${CATALOG_REGISTRY[k].summary}`]),
    [''],
    ['Valid specialty_group values'],
    ...SPECIALTY_CODES.map((c) => [`  ${c}`]),
    [''],
    ['linked_code on Procedures / Services / Fees must reference a code present in the upload or DB.'],
    ['tag.scope must be case / patient / job / plan.'],
    [''],
    ['Consent_Templates · body_html placeholders'],
    ['{{patient_name}}        — Project / patient full name'],
    ['{{patient_age}}         — Age in years at print time'],
    ['{{patient_gender}}      — M / F / Other'],
    ['{{patient_dob}}         — Date of birth (DD/MM/YYYY)'],
    ['{{patient_phone}}       — Primary contact number'],
    ['{{doctor_name}}         — Treating provider'],
    ['{{clinic_name}}         — Clinic / lab name from app_settings'],
    ['{{clinic_address}}      — Clinic postal address'],
    ['{{clinic_phone}}        — Clinic phone'],
    ['{{procedure_list}}      — Bullet list of planned procedures'],
    ['{{tooth_numbers}}       — Comma-separated tooth numbers'],
    ['{{plan_name}}           — Selected treatment plan option'],
    ['{{total_estimate}}      — Plan estimate in workspace currency'],
    ['{{print_date}}          — Date of print (DD/MM/YYYY)'],
    ['{{print_time}}          — Time of print (HH:mm)'],
    ['{{printed_by}}          — Name of staff member who printed'],
    ['{{today}}               — Same as {{print_date}}'],
  ];
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(readme), '_README');

  const out = X.write(wb, { type: 'array', bookType: 'xlsx' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
}

export async function exportBlankTemplate(): Promise<void> {
  // Same workbook, no rows — write headers only.
  const X = XLSX;
  const wb = X.utils.book_new();
  for (const k of CATALOG_KINDS) {
    const def = CATALOG_REGISTRY[k];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['__id', '__delete', ...def.cols]]), def.sheet);
  }
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Workspace Catalog Template — blank']]), '_README');
  const out = X.write(wb, { type: 'array', bookType: 'xlsx' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'workspace-catalog-template.xlsx'; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
}

/** Parse an uploaded workbook into normalised rows (registry-driven). */
export async function parseCatalogWorkbook(buf: ArrayBuffer): Promise<CatalogRow[]> {
  const X = XLSX;
  const wb = X.read(buf, { type: 'array' });
  const rows: CatalogRow[] = [];

  for (const k of CATALOG_KINDS) {
    const def = CATALOG_REGISTRY[k];
    if (k === 'procedure_bom') continue; // handled separately by buildImportPreview
    const ws = wb.Sheets[def.sheet];
    if (!ws) continue;
    const json = X.utils.sheet_to_json<any>(ws, { defval: '' });
    for (const r of json) {
      const key = String(r[def.keyCol] ?? '').trim();
      const id = r.__id ? String(r.__id).trim() : '';
      // Allow rows with an __id even if the key is blank (e.g. accidental delete).
      if (!key && !id) continue;
      rows.push({ kind: k, key: key || id, data: r });
    }
  }

  // Procedure_BOM — keep raw lines under one synthetic CatalogRow per
  // procedure_code so applyImport can rebuild the jsonb array atomically.
  {
    const def = CATALOG_REGISTRY.procedure_bom;
    const ws = wb.Sheets[def.sheet];
    if (ws) {
      const lines = X.utils.sheet_to_json<any>(ws, { defval: '' });
      const byProc = new Map<string, any[]>();
      for (const l of lines) {
        const code = String(l.procedure_code ?? '').trim();
        if (!code) continue;
        if (!byProc.has(code)) byProc.set(code, []);
        byProc.get(code)!.push(l);
      }
      for (const [code, ls] of byProc.entries()) {
        rows.push({ kind: 'procedure_bom', key: code, data: { procedure_code: code, __lines: ls } });
      }
    }
  }

  // Last-wins dedupe within the upload. Prefer __id when present, fall back to key.
  const seen = new Map<string, number>();
  const out: CatalogRow[] = [];
  for (const r of rows) {
    const dedupKey = r.data.__id ? `${r.kind}:id:${r.data.__id}` : `${r.kind}:${r.key}`;
    const k = dedupKey;
    if (seen.has(k)) out[seen.get(k)!] = r;
    else { seen.set(k, out.length); out.push(r); }
  }
  return out;
}

/** Build a dry-run preview by comparing each incoming row against the DB. */
export async function buildImportPreview(rows: CatalogRow[]): Promise<ImportPreviewRow[]> {
  const preview: ImportPreviewRow[] = [];
  await resolveDefaultOrgId();

  // Procedure_BOM is special — strip it, evaluate, append at end.
  const bomRows = rows.filter((r) => r.kind === 'procedure_bom');
  const regularRows = rows.filter((r) => r.kind !== 'procedure_bom');
  rows = regularRows;

  // Group keys + ids per kind so we can fetch existing rows in batches.
  const keysByKind = new Map<CatalogKind, Set<string>>();
  const idsByKind = new Map<CatalogKind, Set<string>>();
  rows.forEach((r) => {
    if (!keysByKind.has(r.kind)) keysByKind.set(r.kind, new Set());
    if (r.key) keysByKind.get(r.kind)!.add(r.key);
    const id = r.data.__id ? String(r.data.__id).trim() : '';
    if (id) {
      if (!idsByKind.has(r.kind)) idsByKind.set(r.kind, new Set());
      idsByKind.get(r.kind)!.add(id);
    }
  });

  // Fetch existing per kind by key …
  const existingByKind = new Map<CatalogKind, Map<string, any>>();
  const existingByKindId = new Map<CatalogKind, Map<string, any>>();
  await Promise.all(Array.from(keysByKind.entries()).map(async ([kind, keys]) => {
    if (!keys.size) return;
    const def = CATALOG_REGISTRY[kind];
    const sb: any = supabase;
    let q: any = sb.from(def.table).select('*').in(def.keyCol, Array.from(keys)).limit(10000);
    if (def.table === 'presets' || def.table === 'inventory_items') q = q.eq('is_deleted', false);
    for (const [col, val] of Object.entries(def.readFilter)) {
      q = Array.isArray(val) ? q.in(col, val) : q.eq(col, val);
    }
    const { data, error } = await q;
    if (error) { console.warn(`[catalog] preview fetch ${kind} failed`, error); return; }
    const map = new Map<string, any>();
    (data || []).forEach((row: any) => map.set(String(row[def.keyCol]), row));
    existingByKind.set(kind, map);
  }));
  // …and by __id (renames / deletes).
  await Promise.all(Array.from(idsByKind.entries()).map(async ([kind, ids]) => {
    if (!ids.size) return;
    const def = CATALOG_REGISTRY[kind];
    const sb: any = supabase;
    const { data, error } = await sb.from(def.table).select('*').in('id', Array.from(ids)).limit(10000);
    if (error) { console.warn(`[catalog] preview id-fetch ${kind} failed`, error); return; }
    const map = new Map<string, any>();
    (data || []).forEach((row: any) => map.set(String(row.id), row));
    existingByKindId.set(kind, map);
  }));

  // Build known-code universe (for linked_code validation): all incoming codes
  // plus all existing codes across procedure/service/fee partitions.
  const knownCodes = new Set<string>();
  rows.forEach((r) => { if (r.data.code) knownCodes.add(String(r.data.code).trim()); });
  const linkKinds: CatalogKind[] = ['procedure', 'service', 'fee'];
  await Promise.all(linkKinds.map(async (k) => {
    const def = CATALOG_REGISTRY[k];
    const sb: any = supabase;
    let q: any = sb.from(def.table).select('code').eq('is_deleted', false).limit(10000);
    for (const [col, val] of Object.entries(def.readFilter)) {
      q = Array.isArray(val) ? q.in(col, val) : q.eq(col, val);
    }
    const { data } = await q;
    (data || []).forEach((p: any) => { if (p.code) knownCodes.add(p.code); });
  }));

  for (const r of rows) {
    const def = CATALOG_REGISTRY[r.kind];
    const wantsDelete = /^(true|1|yes|y)$/i.test(String(r.data.__delete ?? '').trim());
    const id = r.data.__id ? String(r.data.__id).trim() : '';
    // Resolve existing row preferentially by id, then by key.
    const existing = (id && existingByKindId.get(r.kind)?.get(id))
      || existingByKind.get(r.kind)?.get(r.key);

    if (wantsDelete) {
      if (!existing) { preview.push({ kind: r.kind, code: r.key || id, status: 'invalid', incoming: r, reason: '__delete=TRUE but no matching row in DB' }); continue; }
      preview.push({ kind: r.kind, code: existing[def.keyCol] || r.key, status: 'delete', incoming: r, existingId: existing.id });
      continue;
    }

    if (!r.key && !id) { preview.push({ kind: r.kind, code: '', status: 'invalid', incoming: r, reason: `missing ${def.keyCol}` }); continue; }

    if (def.validate) {
      const reason = def.validate(r.data, knownCodes);
      if (reason) { preview.push({ kind: r.kind, code: r.key, status: 'invalid', incoming: r, reason }); continue; }
    }

    if (!existing) { preview.push({ kind: r.kind, code: r.key, status: 'new', incoming: r }); continue; }

    // Compare payloads to detect unchanged rows.
    const next = def.toPayload(r.data);
    const same = Object.keys(next).every((k) => {
      const a = (next as any)[k];
      const b = (existing as any)[k];
      if (a == null && b == null) return true;
      if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
      return String(a ?? '') === String(b ?? '');
    });
    preview.push({
      kind: r.kind, code: r.key,
      status: same ? 'unchanged' : 'conflict',
      incoming: r,
      existingId: existing.id,
    });
  }

  // --- BOM preview ---------------------------------------------------------
  if (bomRows.length) {
    const sb: any = supabase;
    const codes = Array.from(new Set(bomRows.map((r) => r.key)));
    const [{ data: procs }, { data: items }] = await Promise.all([
      sb.from('presets').select('id,code,mappings').eq('type', 'procedure').eq('is_deleted', false).in('code', codes).limit(10000),
      sb.from('inventory_items').select('id,name').eq('is_deleted', false).limit(10000),
    ]);
    const procByCode = new Map<string, any>((procs || []).map((p: any) => [p.code, p]));
    const itemByName = new Map<string, any>((items || []).map((i: any) => [String(i.name).toLowerCase(), i]));
    for (const r of bomRows) {
      const proc = procByCode.get(r.key);
      if (!proc) { preview.push({ kind: 'procedure_bom', code: r.key, status: 'invalid', incoming: r, reason: `procedure_code "${r.key}" not found` }); continue; }
      const lines: any[] = r.data.__lines || [];
      const issues: string[] = [];
      const nextBom: any[] = [];
      for (const l of lines) {
        const del = /^(true|1|yes|y)$/i.test(String(l.__delete ?? '').trim());
        if (del) continue;
        const it = itemByName.get(String(l.item_name || '').toLowerCase());
        const qty = Number(l.qty);
        if (!it) { issues.push(`item "${l.item_name}" not found`); continue; }
        if (!Number.isFinite(qty) || qty <= 0) { issues.push(`bad qty for "${l.item_name}"`); continue; }
        nextBom.push({ inventory_item_id: it.id, qty, notes: l.notes ? String(l.notes) : undefined });
      }
      if (issues.length) { preview.push({ kind: 'procedure_bom', code: r.key, status: 'invalid', incoming: r, reason: issues.join('; ') }); continue; }
      const prevBom = Array.isArray(proc.mappings?.bom) ? proc.mappings.bom : [];
      const same = JSON.stringify(prevBom) === JSON.stringify(nextBom);
      preview.push({
        kind: 'procedure_bom',
        code: r.key,
        status: same ? 'unchanged' : (prevBom.length ? 'conflict' : 'new'),
        incoming: { ...r, data: { ...r.data, __nextBom: nextBom, __procId: proc.id, __mappings: proc.mappings || {} } },
        existingId: proc.id,
      });
    }
  }

  return preview;
}

/** Apply decisions: insert new + upsert chosen conflicts. Row-level commits. */
export async function applyImport(
  preview: ImportPreviewRow[],
  decisions: Record<string, ConflictDecision['action']>,
): Promise<{ inserted: number; updated: number; deleted: number; skipped: number; errors: string[] }> {
  const result = { inserted: 0, updated: 0, deleted: 0, skipped: 0, errors: [] as string[] };
  await resolveDefaultOrgId();

  // Resolve current user once for audit attribution.
  let actorId = 'system';
  let actorName = 'Bulk Catalog Import';
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) { actorId = user.id; actorName = user.email || user.id; }
  } catch { /* non-fatal */ }

  // Organisations first: Circles created in the same run need one to belong to.
  const KIND_ORDER: Partial<Record<CatalogKind, number>> = { organisation: -2, record: -1 };
  const ordered = [...preview].sort((a, b) => (KIND_ORDER[a.kind] ?? 0) - (KIND_ORDER[b.kind] ?? 0));

  for (const row of ordered) {
    const decisionKey = `${row.kind}:${row.code}`;
    const decision: ConflictDecision['action'] = row.status === 'new' ? 'replace'
      : row.status === 'conflict' ? (decisions[decisionKey] || 'keep')
      : row.status === 'delete' ? 'replace'
      : 'keep';

    if (decision === 'keep' || row.status === 'unchanged' || row.status === 'invalid') {
      result.skipped++; continue;
    }

    const def = CATALOG_REGISTRY[row.kind];

    // BOM: write next mappings.bom on the matched procedure preset.
    if (row.kind === 'procedure_bom') {
      if (!row.existingId) { result.skipped++; continue; }
      const next = (row.incoming.data as any).__nextBom || [];
      const mappings = { ...((row.incoming.data as any).__mappings || {}), bom: next };
      const sb: any = supabase;
      const { error } = await sb.from('presets').update({ mappings }).eq('id', row.existingId);
      if (error) { result.errors.push(`procedure_bom/${row.code}: ${error.message}`); continue; }
      result.updated++;
      void supabase.from('audit_logs').insert({
        action: 'catalog.procedure_bom.update',
        target_type: 'presets:procedure_bom',
        target_id: row.existingId,
        target_name: row.code,
        user_id: actorId,
        user_name: actorName,
        details: `source: bulk_catalog_import; lines=${next.length}`,
        severity: 'info',
      } as any);
      continue;
    }

    // Removing a workspace row (organisation, record, Circle, lexicon term)
    // never hard-deletes — history and links must survive, so it archives.
    const ARCHIVE_PATCH: Partial<Record<CatalogKind, Record<string, any>>> = {
      organisation: { archived_at: new Date().toISOString() },
      record: { is_deleted: true },
      circle: { is_deleted: true },
      lexicon: { active: false },
    };
    if (row.status === 'delete' && row.existingId && ARCHIVE_PATCH[row.kind]) {
      const sb: any = supabase;
      const { error } = await sb.from(def.table).update(ARCHIVE_PATCH[row.kind]).eq('id', row.existingId);
      if (error) { result.errors.push(`${row.kind}/${row.code}: archive failed: ${error.message}`); continue; }
      result.deleted++;
      void supabase.from('audit_logs').insert({
        action: `catalog.${row.kind}.archive`,
        target_type: `${def.table}:${row.kind}`,
        target_id: row.existingId,
        target_name: row.code,
        user_id: actorId,
        user_name: actorName,
        details: 'source: bulk_catalog_import (archived, not deleted)',
        severity: 'warning',
      } as any);
      continue;
    }

    // Hard delete branch.
    if (row.status === 'delete' && row.existingId) {
      const sb: any = supabase;
      // Snapshot for audit before delete.
      const { data: prior } = await sb.from(def.table).select('*').eq('id', row.existingId).maybeSingle();
      const { error } = await sb.from(def.table).delete().eq('id', row.existingId);
      if (error) { result.errors.push(`${row.kind}/${row.code}: delete failed: ${error.message}`); continue; }
      result.deleted++;
      void supabase.from('audit_logs').insert({
        action: `catalog.${row.kind}.delete`,
        target_type: `${def.table}:${row.kind}`,
        target_id: row.existingId,
        target_name: String(prior?.name ?? row.code),
        user_id: actorId,
        user_name: actorName,
        details: 'source: bulk_catalog_import (hard delete)',
        severity: 'critical',
        old_value: prior ? JSON.stringify(prior).slice(0, 4000) : null,
      } as any);
      continue;
    }

    // A brand-new workspace has no organisation until this run creates one.
    if (row.kind === 'circle' && !DEFAULT_ORG_ID) { resetDefaultOrgCache(); await resolveDefaultOrgId(); }
    const payload = def.toPayload(row.incoming.data);
    // Ensure the key column is always present in the payload.
    if (payload[def.keyCol] == null || payload[def.keyCol] === '') {
      (payload as any)[def.keyCol] = row.code;
    }

    const sb: any = supabase;
    const { error } = row.existingId
      ? await sb.from(def.table).update(payload).eq('id', row.existingId)
      : await sb.from(def.table).insert(payload);
    if (error) { result.errors.push(`${row.kind}/${row.code}: ${error.message}`); continue; }
    if (row.existingId) result.updated++; else result.inserted++;

    void supabase.from('audit_logs').insert({
      action: row.existingId ? `catalog.${row.kind}.update` : `catalog.${row.kind}.insert`,
      target_type: `${def.table}:${row.kind}`,
      target_id: row.existingId || row.code,
      target_name: String(payload.name ?? row.code),
      user_id: actorId,
      user_name: actorName,
      details: 'source: bulk_catalog_import',
      new_value: JSON.stringify(payload).slice(0, 4000),
    });
  }

  return result;
}
