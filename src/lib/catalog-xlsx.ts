/**
 * catalog-xlsx — bulk export / import helpers for the clinical catalog.
 * Industry standard: single XLSX workbook, one sheet per preset type,
 * keyed by `code`. Re-uses the SheetJS CDN loader from exporters.ts.
 */
import { supabase } from '@/integrations/supabase/client';
import { SPECIALTY_CODES } from '@/lib/specialty-colors';
import * as XLSX from 'xlsx';

export async function loadSheetJs() { return XLSX; }

export const SHEET_NAMES = {
  icd10: 'ICD10_Findings',
  procedure: 'CDT_Procedures',
  service: 'Services_Fees',
  fee: 'Fees',
  item: 'Inventory_Items',
  expense_item: 'Expense_Items',
  request_type: 'Request_Types',
  tag: 'Tags',
  consent: 'Consent_Templates',
  readme: '_README',
} as const;

type PresetType = 'icd10' | 'procedure' | 'service' | 'fee' | 'item' | 'expense_item' | 'request_type' | 'tag';

export interface CatalogRow {
  type: PresetType | 'consent';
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
  linked_code?: string | null;
  scope?: string | null;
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
  const X = XLSX;

  const [presetsRes, templatesRes] = await Promise.all([
    supabase.from('presets').select('*')
      .in('type', ['icd10', 'procedure', 'service', 'fee', 'item', 'expense_item', 'request_type', 'tag'])
      .eq('is_deleted', false).limit(10000),
    supabase.from('consent_templates').select('*').limit(2000),
  ]);

  const presets = presetsRes.data || [];
  const templates = templatesRes.data || [];
  const byType = (t: string) => presets.filter((p: any) => p.type === t);

  const icd10Rows = [
    ['code', 'name', 'specialty_group', 'description', 'active'],
    ...byType('icd10').map((p: any) => [p.code || '', p.name || '', p.specialty_group || '', p.description || '', p.active !== false]),
  ];
  const cdtRows = [
    ['code', 'name', 'specialty_group', 'description', 'unit_price', 'tax_rate', 'linked_code', 'active'],
    ...byType('procedure').map((p: any) => [p.code || '', p.name || '', p.specialty_group || '', p.description || '', p.unit_price ?? p.fee_usd ?? '', p.tax_rate ?? '', p.mappings?.linked_code || '', p.active !== false]),
  ];
  const svcRows = [
    ['code', 'name', 'category', 'unit', 'unit_price', 'tax_rate', 'linked_code', 'active'],
    ...byType('service').map((p: any) => [p.code || '', p.name || '', p.category || '', p.unit || '', p.unit_price ?? '', p.tax_rate ?? '', p.mappings?.linked_code || '', p.active !== false]),
  ];
  const feeRows = [
    ['code', 'name', 'linked_code', 'unit_price', 'tax_rate', 'active'],
    ...byType('fee').map((p: any) => [p.code || '', p.name || '', p.mappings?.linked_code || '', p.unit_price ?? '', p.tax_rate ?? '', p.active !== false]),
  ];
  const itemRows = [
    ['code', 'name', 'category', 'unit', 'unit_price', 'active'],
    ...byType('item').map((p: any) => [p.code || '', p.name || '', p.category || '', p.unit || '', p.unit_price ?? '', p.active !== false]),
  ];
  const expenseRows = [
    ['code', 'name', 'category', 'active'],
    ...byType('expense_item').map((p: any) => [p.code || '', p.name || '', p.category || '', p.active !== false]),
  ];
  const reqRows = [
    ['code', 'name', 'category', 'active'],
    ...byType('request_type').map((p: any) => [p.code || '', p.name || '', p.category || '', p.active !== false]),
  ];
  const tagRows = [
    ['code', 'name', 'scope', 'active'],
    ...byType('tag').map((p: any) => [p.code || p.name || '', p.name || '', p.category || '', p.active !== false]),
  ];

  const consentRows = [
    ['code', 'name', 'category', 'body_html', 'active'],
    ...templates.map((t: any) => [t.id, t.name || '', t.category || '', t.body_html || '', t.is_active !== false]),
  ];

  const readme = [
    ['Clinical Catalog Template'],
    ['Edit the sheets below and upload to Admin → Catalogs → Upload XLSX.'],
    ['One workbook covers every bulkable catalog. Sheets you do not edit are ignored.'],
    [''],
    ['Key column = `code` (unique per sheet). Tags also key on `name`.'],
    ['Booleans accept TRUE / FALSE / 1 / 0. Empty cells = unchanged.'],
    [''],
    ['Valid specialty_group values:'],
    ...SPECIALTY_CODES.map((c) => [c]),
    [''],
    ['linked_code on Procedures/Services/Fees must reference an existing code (in the upload or DB).'],
    ['Conflict on upload: existing rows with the same code surface a Keep / Replace / Skip dialog.'],
    ['Duplicates within a sheet: last row wins, a warning is shown in the preview.'],
    [''],
    ['── Consent_Templates · body_html placeholders ──'],
    ['Use these tokens anywhere inside body_html. They are resolved at print time'],
    ['from the project / clinic / provider / treatment context:'],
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

  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(icd10Rows), SHEET_NAMES.icd10);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(cdtRows), SHEET_NAMES.procedure);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(svcRows), SHEET_NAMES.service);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(feeRows), SHEET_NAMES.fee);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(itemRows), SHEET_NAMES.item);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(expenseRows), SHEET_NAMES.expense_item);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(reqRows), SHEET_NAMES.request_type);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(tagRows), SHEET_NAMES.tag);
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
  const X = XLSX;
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
    linked_code: r.linked_code ? String(r.linked_code).trim() : null,
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.service, 'service', (r) => ({
    type: 'service', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    category: r.category ? String(r.category) : null,
    unit: r.unit ? String(r.unit) : null,
    unit_price: toNum(r.unit_price),
    tax_rate: toNum(r.tax_rate),
    linked_code: r.linked_code ? String(r.linked_code).trim() : null,
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.fee, 'fee', (r) => ({
    type: 'fee', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    linked_code: r.linked_code ? String(r.linked_code).trim() : null,
    unit_price: toNum(r.unit_price),
    tax_rate: toNum(r.tax_rate),
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.item, 'item', (r) => ({
    type: 'item', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    category: r.category ? String(r.category) : null,
    unit: r.unit ? String(r.unit) : null,
    unit_price: toNum(r.unit_price),
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.expense_item, 'expense_item', (r) => ({
    type: 'expense_item', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    category: r.category ? String(r.category) : null,
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.request_type, 'request_type', (r) => ({
    type: 'request_type', code: String(r.code || '').trim(), name: String(r.name || '').trim(),
    category: r.category ? String(r.category) : null,
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.tag, 'tag', (r) => ({
    type: 'tag', code: String(r.code || r.name || '').trim(), name: String(r.name || '').trim(),
    scope: r.scope ? String(r.scope).trim() : null,
    active: toBool(r.active),
  }));
  grab(SHEET_NAMES.consent, 'consent', (r) => ({
    type: 'consent', code: String(r.code || r.name || '').trim(), name: String(r.name || '').trim(),
    category: r.category ? String(r.category) : 'general',
    body_html: r.body_html ? String(r.body_html) : '',
    active: toBool(r.active),
  }));

  // Last-wins dedupe within the upload
  const seen = new Map<string, number>();
  const out: CatalogRow[] = [];
  for (const r of rows) {
    const k = `${r.type}:${r.code}`;
    if (seen.has(k)) out[seen.get(k)!] = r;
    else { seen.set(k, out.length); out.push(r); }
  }
  return out;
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

  // Build code universe for interlink validation (DB + upload)
  const knownCodes = new Set<string>();
  (presetsRes.data || []).forEach((p: any) => knownCodes.add(p.code));
  rows.forEach((r) => knownCodes.add(r.code));

  for (const r of rows) {
    if (!r.code) { preview.push({ type: r.type, code: '', status: 'invalid', incoming: r, reason: 'missing code' }); continue; }
    if ((r.type === 'icd10' || r.type === 'procedure') && r.specialty_group && !(SPECIALTY_CODES as readonly string[]).includes(r.specialty_group)) {
      preview.push({ type: r.type, code: r.code, status: 'invalid', incoming: r, reason: `unknown specialty_group "${r.specialty_group}"` }); continue;
    }
    if ((r.type === 'procedure' || r.type === 'service' || r.type === 'fee') && r.linked_code && !knownCodes.has(r.linked_code)) {
      preview.push({ type: r.type, code: r.code, status: 'invalid', incoming: r, reason: `linked_code "${r.linked_code}" not found` }); continue;
    }
    if (r.type === 'tag' && r.scope && !['case','patient','job','plan'].includes(r.scope)) {
      preview.push({ type: r.type, code: r.code, status: 'invalid', incoming: r, reason: `tag scope must be case/patient/job/plan` }); continue;
    }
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

  // Resolve current user once for audit attribution.
  let actorId = 'system';
  let actorName = 'Bulk Catalog Import';
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) { actorId = user.id; actorName = user.email || user.id; }
  } catch { /* non-fatal */ }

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
      void supabase.from('audit_logs').insert({
        action: row.existingId ? 'catalog.consent.update' : 'catalog.consent.insert',
        target_type: 'consent_template',
        target_id: row.existingId || row.code,
        target_name: row.incoming.name,
        user_id: actorId,
        user_name: actorName,
        details: 'source: bulk_catalog_import',
        new_value: JSON.stringify(payload).slice(0, 4000),
      });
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
    if (row.incoming.linked_code) presetPayload.mappings = { linked_code: row.incoming.linked_code };
    if (row.incoming.scope) presetPayload.category = row.incoming.scope; // tags: scope stored in category
    const { error } = row.existingId
      ? await supabase.from('presets').update(presetPayload).eq('id', row.existingId)
      : await supabase.from('presets').insert(presetPayload);
    if (error) { result.errors.push(`${row.code}: ${error.message}`); continue; }
    if (row.existingId) result.updated++; else result.inserted++;
    void supabase.from('audit_logs').insert({
      action: row.existingId ? `catalog.${row.type}.update` : `catalog.${row.type}.insert`,
      target_type: `preset:${row.type}`,
      target_id: row.existingId || row.code,
      target_name: row.incoming.name,
      user_id: actorId,
      user_name: actorName,
      details: 'source: bulk_catalog_import',
      new_value: JSON.stringify(presetPayload).slice(0, 4000),
    });
  }

  return result;
}
