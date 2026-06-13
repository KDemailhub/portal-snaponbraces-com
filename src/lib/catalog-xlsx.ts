/**
 * catalog-xlsx — bulk export / import helpers for the clinical catalog.
 * Industry standard: single XLSX workbook, one sheet per preset type,
 * keyed by `code`. Re-uses the SheetJS CDN loader from exporters.ts.
 */
import { supabase } from '@/integrations/supabase/client';
import { SPECIALTY_CODES } from '@/lib/specialty-colors';

interface SheetJsLib {
  utils: {
    aoa_to_sheet(data: unknown[][]): unknown;
    sheet_to_json<T = any>(ws: unknown, opts?: { defval?: any }): T[];
    book_new(): { SheetNames: string[]; Sheets: Record<string, unknown> };
    book_append_sheet(wb: unknown, ws: unknown, name: string): void;
  };
  read(data: ArrayBuffer, opts: { type: 'array' }): { SheetNames: string[]; Sheets: Record<string, unknown> };
  write(wb: unknown, opts: { type: 'array'; bookType: 'xlsx' }): ArrayBuffer;
}

let sheetJsPromise: Promise<SheetJsLib> | null = null;
export function loadSheetJs(): Promise<SheetJsLib> {
  if (sheetJsPromise) return sheetJsPromise;
  sheetJsPromise = new Promise((resolve, reject) => {
    const existing = (window as any).XLSX;
    if (existing) { resolve(existing); return; }
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.20.3/dist/xlsx.full.min.js';
    s.async = true;
    s.onload = () => { const X = (window as any).XLSX; X ? resolve(X) : reject(new Error('SheetJS failed to load')); };
    s.onerror = () => reject(new Error('Could not load SheetJS from CDN'));
    document.head.appendChild(s);
  });
  return sheetJsPromise;
}

export const SHEET_NAMES = {
  icd10: 'ICD10_Findings',
  procedure: 'CDT_Procedures',
  service: 'Services_Fees',
  consent: 'Consent_Templates',
  readme: '_README',
} as const;

export interface CatalogRow {
  type: 'icd10' | 'procedure' | 'service' | 'consent';
  code: string;
  name: string;
  specialty_group?: string | null;
  category?: string | null;
  description?: string | null;
  unit?: string | null;
  unit_price?: number | null;
  tax_rate?: number | null;
  active?: boolean;
  body_html?: string | null;
}

export interface ConflictDecision { action: 'replace' | 'keep' | 'skip' }

export interface ImportPreviewRow {
  type: CatalogRow['type'];
  code: string;
  status: 'new' | 'update' | 'unchanged' | 'conflict' | 'invalid';
  incoming: CatalogRow;
  existingId?: string;
  reason?: string;
}

/** Build the workbook from live data and trigger a download. */
export async function exportCatalog(filename = 'clinical-catalog.xlsx'): Promise<void> {
  const X = await loadSheetJs();

  const [presetsRes, templatesRes] = await Promise.all([
    supabase.from('presets').select('*').in('type', ['icd10', 'procedure', 'service']).eq('is_deleted', false).limit(5000),
    supabase.from('consent_templates').select('*').limit(2000),
  ]);

  const presets = presetsRes.data || [];
  const templates = templatesRes.data || [];

  const icd10Rows = [
    ['code', 'name', 'specialty_group', 'description', 'active'],
    ...presets.filter((p: any) => p.type === 'icd10').map((p: any) => [
      p.code || '', p.name || '', p.specialty_group || '', p.description || '', p.active !== false,
    ]),
  ];

  const cdtRows = [
    ['code', 'name', 'specialty_group', 'description', 'unit_price', 'tax_rate', 'active'],
    ...presets.filter((p: any) => p.type === 'procedure').map((p: any) => [
      p.code || '', p.name || '', p.specialty_group || '', p.description || '',
      p.unit_price ?? p.fee_usd ?? '', p.tax_rate ?? '', p.active !== false,
    ]),
  ];

  const svcRows = [
    ['code', 'name', 'category', 'unit', 'unit_price', 'tax_rate', 'active'],
    ...presets.filter((p: any) => p.type === 'service').map((p: any) => [
      p.code || '', p.name || '', p.category || '', p.unit || '', p.unit_price ?? '', p.tax_rate ?? '', p.active !== false,
    ]),
  ];

  const consentRows = [
    ['code', 'name', 'category', 'body_html', 'active'],
    ...templates.map((t: any) => [t.id, t.name || '', t.category || '', t.body_html || '', t.is_active !== false]),
  ];

  const readme = [
    ['Clinical Catalog Template'],
    ['Edit the sheets below and upload to Admin → Clinical Catalog → Import.'],
    [''],
    ['Key column = `code` (unique per sheet).'],
    ['Valid specialty_group values:'],
    ...SPECIALTY_CODES.map((c) => [c]),
    [''],
    ['Conflict on upload: existing rows with the same code surface a Keep / Replace / Skip dialog.'],
    ['Boolean columns accept TRUE / FALSE / 1 / 0.'],
  ];

  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(icd10Rows), SHEET_NAMES.icd10);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(cdtRows), SHEET_NAMES.procedure);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(svcRows), SHEET_NAMES.service);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(consentRows), SHEET_NAMES.consent);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(readme), SHEET_NAMES.readme);

  const out = X.write(wb, { type: 'array', bookType: 'xlsx' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
}

export async function exportBlankTemplate(): Promise<void> {
  return exportCatalog('clinical-catalog-template.xlsx');
}

const toBool = (v: any): boolean => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return /^(true|1|yes|y)$/i.test(v.trim());
  return true;
};

const toNum = (v: any): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
};

/** Parse an uploaded workbook into normalised rows. */
export async function parseCatalogWorkbook(buf: ArrayBuffer): Promise<CatalogRow[]> {
  const X = await loadSheetJs();
  const wb = X.read(buf, { type: 'array' });
  const rows: CatalogRow[] = [];

  const grab = (sheetName: string, type: CatalogRow['type'], map: (r: any) => CatalogRow | null) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const json = X.utils.sheet_to_json<any>(ws, { defval: '' });
    json.forEach((r) => { const out = map(r); if (out && out.code) rows.push(out); });
  };

  grab(SHEET_NAMES.icd10, 'icd10', (r) => ({
    type: 'icd10', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    specialty_group: r.specialty_group ? String(r.specialty_group).trim() : null,
    description: r.description ? String(r.description) : null,
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.procedure, 'procedure', (r) => ({
    type: 'procedure', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    specialty_group: r.specialty_group ? String(r.specialty_group).trim() : null,
    description: r.description ? String(r.description) : null,
    unit_price: toNum(r.unit_price),
    tax_rate: toNum(r.tax_rate),
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.service, 'service', (r) => ({
    type: 'service', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    category: r.category ? String(r.category) : null,
    unit: r.unit ? String(r.unit) : null,
    unit_price: toNum(r.unit_price),
    tax_rate: toNum(r.tax_rate),
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.consent, 'consent', (r) => ({
    type: 'consent', code: String(r.code || r.name || '').trim(), name: String(r.name || '').trim(),
    category: r.category ? String(r.category) : 'general',
    body_html: r.body_html ? String(r.body_html) : '',
    active: toBool(r.active),
  }));

  return rows;
}

/** Build a dry-run preview by comparing each incoming row against the DB. */
export async function buildImportPreview(rows: CatalogRow[]): Promise<ImportPreviewRow[]> {
  const preview: ImportPreviewRow[] = [];

  const presetCodes = rows.filter((r) => r.type !== 'consent').map((r) => r.code);
  const consentNames = rows.filter((r) => r.type === 'consent').map((r) => r.name);

  const [presetsRes, consentsRes] = await Promise.all([
    presetCodes.length
      ? supabase.from('presets').select('id, code, type, name, specialty_group, unit_price, tax_rate, description, active, is_deleted').in('code', presetCodes).eq('is_deleted', false)
      : Promise.resolve({ data: [] as any[] }),
    consentNames.length
      ? supabase.from('consent_templates').select('id, name, category, body_html, is_active').in('name', consentNames)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const presetMap = new Map<string, any>();
  (presetsRes.data || []).forEach((p: any) => presetMap.set(`${p.type}:${p.code}`, p));
  const consentMap = new Map<string, any>();
  (consentsRes.data || []).forEach((c: any) => consentMap.set(c.name, c));

  for (const r of rows) {
    if (!r.code) { preview.push({ type: r.type, code: '', status: 'invalid', incoming: r, reason: 'missing code' }); continue; }
    if (r.type === 'consent') {
      const exists = consentMap.get(r.name);
      if (!exists) preview.push({ type: r.type, code: r.code, status: 'new', incoming: r });
      else preview.push({ type: r.type, code: r.code, status: 'conflict', incoming: r, existingId: exists.id, reason: 'template with same name exists' });
      continue;
    }
    const exists = presetMap.get(`${r.type}:${r.code}`);
    if (!exists) { preview.push({ type: r.type, code: r.code, status: 'new', incoming: r }); continue; }
    const same = exists.name === r.name
      && (exists.specialty_group || null) === (r.specialty_group || null)
      && (exists.unit_price ?? null) == (r.unit_price ?? null)
      && (exists.tax_rate ?? null) == (r.tax_rate ?? null)
      && (exists.description || null) === (r.description || null)
      && Boolean(exists.active) === Boolean(r.active);
    preview.push({
      type: r.type,
      code: r.code,
      status: same ? 'unchanged' : 'conflict',
      incoming: r,
      existingId: exists.id,
    });
  }

  return preview;
}

/** Apply decisions: insert new + upsert chosen conflicts. */
export async function applyImport(preview: ImportPreviewRow[], decisions: Record<string, ConflictDecision['action']>): Promise<{ inserted: number; updated: number; skipped: number; errors: string[] }> {
  const result = { inserted: 0, updated: 0, skipped: 0, errors: [] as string[] };

  for (const row of preview) {
    const key = `${row.type}:${row.code}`;
    const decision: ConflictDecision['action'] = row.status === 'new' ? 'replace'
      : row.status === 'conflict' ? (decisions[key] || 'keep')
      : 'keep';

    if (decision === 'keep' || row.status === 'unchanged' || row.status === 'invalid') {
      result.skipped++; continue;
    }

    if (row.type === 'consent') {
      const payload = { name: row.incoming.name, category: row.incoming.category || 'general', body_html: row.incoming.body_html || '', is_active: row.incoming.active !== false };
      const { error } = row.existingId
        ? await supabase.from('consent_templates').update(payload).eq('id', row.existingId)
        : await supabase.from('consent_templates').insert(payload);
      if (error) { result.errors.push(`${row.code}: ${error.message}`); continue; }
      if (row.existingId) result.updated++; else result.inserted++;
      continue;
    }

    const presetPayload: any = {
      type: row.type,
      code: row.incoming.code,
      name: row.incoming.name,
      specialty_group: row.incoming.specialty_group || null,
      description: row.incoming.description || null,
      unit_price: row.incoming.unit_price ?? null,
      tax_rate: row.incoming.tax_rate ?? null,
      category: row.incoming.category || null,
      unit: row.incoming.unit || null,
      active: row.incoming.active !== false,
    };
    const { error } = row.existingId
      ? await supabase.from('presets').update(presetPayload).eq('id', row.existingId)
      : await supabase.from('presets').insert(presetPayload);
    if (error) { result.errors.push(`${row.code}: ${error.message}`); continue; }
    if (row.existingId) result.updated++; else result.inserted++;
  }

  return result;
}
