#!/usr/bin/env node
/**
 * import-catalog-workbook — loads a catalogue workbook (same sheet layout as
 * Admin → Catalogs → Download) straight into the database with the service
 * role. Mirrors the payload shapes in src/lib/catalog-xlsx.ts.
 *
 * Idempotent: rows are matched on the sheet's key column (code or name,
 * case-insensitive) within the same kind, so re-running updates instead of
 * duplicating.
 *
 *   node scripts/import-catalog-workbook.mjs <file.xlsx> [--dry]
 */
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const DRY = process.argv.includes('--dry');
if (!file) { console.error('usage: import-catalog-workbook.mjs <file.xlsx> [--dry]'); process.exit(1); }
const URL_BASE = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) { console.error('backend credentials missing'); process.exit(1); }

const txt = (v) => (v == null ? '' : String(v)).trim();
const num = (v) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const bool = (v) => (v === undefined || v === null || v === '' ? true : typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : /^(true|1|yes|y)$/i.test(String(v).trim()));

const presetBase = (r, defaults) => ({
  ...defaults,
  code: r.code ? txt(r.code) : null,
  name: txt(r.name),
  description: r.description ? String(r.description) : null,
  unit_price: num(r.unit_price ?? r.fee_usd),
  tax_rate: num(r.tax_rate),
  unit: r.unit ? String(r.unit) : null,
  active: bool(r.active),
  ...(r.specialty_group ? { specialty_group: txt(r.specialty_group) } : {}),
  ...(r.category && !defaults.category ? { category: txt(r.category) } : {}),
  ...(r.linked_code ? { mappings: { linked_code: txt(r.linked_code) } } : {}),
  ...(r.discount_type ? { discount_type: txt(r.discount_type) } : {}),
  ...(r.discount_value != null && r.discount_value !== '' ? { discount_value: num(r.discount_value) } : {}),
});
const withFields = (r, payload) => {
  if (!r.fields_json) return payload;
  try { const p = JSON.parse(String(r.fields_json)); if (Array.isArray(p)) return { ...payload, fields: p }; } catch { /* ignore */ }
  return payload;
};

const KINDS = [
  { sheet: 'ICD10_Findings', table: 'presets', key: 'code', filter: { type: 'icd10' }, payload: (r) => presetBase(r, { type: 'icd10' }) },
  { sheet: 'CDT_Procedures', table: 'presets', key: 'code', filter: { type: 'procedure' }, payload: (r) => presetBase(r, { type: 'procedure' }) },
  { sheet: 'Services', table: 'presets', key: 'code', filter: { type: 'service' }, payload: (r) => presetBase(r, { type: 'service' }) },
  { sheet: 'Fees', table: 'presets', key: 'code', filter: { type: 'case', category: 'fee' }, payload: (r) => presetBase(r, { type: 'case', category: 'fee' }) },
  { sheet: 'Taxes', table: 'presets', key: 'code', filter: { type: 'case', category: 'tax' }, payload: (r) => presetBase(r, { type: 'case', category: 'tax' }) },
  { sheet: 'Discounts', table: 'presets', key: 'code', filter: { type: 'case', category: 'discount' }, payload: (r) => presetBase(r, { type: 'case', category: 'discount' }) },
  { sheet: 'Request_Types', table: 'presets', key: 'name', filter: { type: 'case', category: 'request_type' }, payload: (r) => withFields(r, presetBase(r, { type: 'case', category: 'request_type' })) },
  { sheet: 'Work_Order_Presets', table: 'presets', key: 'name', filter: { type: 'case', category: 'work_order' }, payload: (r) => withFields(r, presetBase(r, { type: 'case', category: 'work_order' })) },
  { sheet: 'Plan_Presets', table: 'presets', key: 'name', filter: { type: 'case', category: 'plan_preset' }, payload: (r) => withFields(r, presetBase(r, { type: 'case', category: 'plan_preset' })) },
  { sheet: 'Expense_Items', table: 'presets', key: 'name', filter: { type: 'case', category: 'expense_item' }, payload: (r) => presetBase(r, { type: 'case', category: 'expense_item' }) },
  { sheet: 'Tags', table: 'presets', key: 'name', filter: { type: 'case', category: 'tag' }, payload: (r) => ({ ...presetBase(r, { type: 'case', category: 'tag' }), description: r.scope ? txt(r.scope) : 'case' }) },
  { sheet: 'Inventory_Items', table: 'inventory_items', key: 'name', filter: {}, payload: (r) => ({
      name: txt(r.name), category: r.category ? String(r.category) : null, unit: r.unit ? String(r.unit) : null,
      cost_per_unit: num(r.cost_per_unit), current_stock: num(r.current_stock) ?? 0, min_stock: num(r.min_stock) ?? 0,
      supplier: r.supplier ? String(r.supplier) : null, notes: r.notes ? String(r.notes) : null, is_deleted: !bool(r.active),
    }) },
  { sheet: 'Consent_Templates', table: 'consent_templates', key: 'name', filter: {}, payload: (r) => {
      const base = { name: txt(r.name), category: r.category ? String(r.category) : 'general', body_html: r.body_html ? String(r.body_html) : '', is_active: bool(r.active) };
      if (r.fields_json) { try { const p = JSON.parse(String(r.fields_json)); if (Array.isArray(p)) base.fields = p; } catch { /* ignore */ } }
      return base;
    } },
];

async function rest(path, init = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers || {}) },
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${t}`);
  return t ? JSON.parse(t) : null;
}

const wb = XLSX.read(readFileSync(file));
const report = [];

for (const kind of KINDS) {
  const ws = wb.Sheets[kind.sheet];
  if (!ws) { report.push([kind.sheet, 'sheet missing', 0, 0]); continue; }
  const rows = XLSX.utils.sheet_to_json(ws, { defval: '' }).filter((r) => txt(r[kind.key]));
  const query = Object.entries(kind.filter).map(([c, v]) => `${c}=eq.${v}`).join('&');
  const existing = await rest(`${kind.table}?select=id,${kind.key}${query ? `&${query}` : ''}&limit=20000`);
  const byKey = new Map(existing.map((e) => [txt(e[kind.key]).toLowerCase(), e.id]));

  const inserts = [], updates = [];
  const seen = new Set();
  for (const r of rows) {
    const k = txt(r[kind.key]).toLowerCase();
    if (seen.has(k)) continue; // duplicate inside the sheet — first wins
    seen.add(k);
    const payload = kind.payload(r);
    const id = byKey.get(k);
    if (id) updates.push({ id, payload }); else inserts.push(payload);
  }
  if (!DRY) {
    for (let i = 0; i < inserts.length; i += 300) await rest(kind.table, { method: 'POST', body: JSON.stringify(inserts.slice(i, i + 300)) });
    for (const u of updates) await rest(`${kind.table}?id=eq.${u.id}`, { method: 'PATCH', body: JSON.stringify(u.payload) });
  }
  report.push([kind.sheet, `${rows.length} rows`, inserts.length, updates.length]);
}

console.log('sheet'.padEnd(22), 'read'.padEnd(12), 'create', 'update');
for (const [s, read, c, u] of report) console.log(String(s).padEnd(22), String(read).padEnd(12), String(c).padEnd(6), u);
console.log(DRY ? '\ndry run — nothing written' : '\ndone');
