/**
 * spreadsheet-export — CSV + Excel export of every dataset, in one ZIP.
 *
 * Complements the JSON backup ZIP on Admin → Backup & Restore. That ZIP is the
 * restore path (checksums, transaction, FK order). THIS export is the human
 * one: one CSV per dataset, one combined workbook, and a README naming every
 * file with its row count and the date.
 *
 * Datasets are flagged `importable` when a spreadsheet round-trip is safe:
 * the sheet carries `id`, and loading it back updates known rows / creates
 * blank-id rows without touching anything else. Money and clinical history is
 * deliberately export-only — paid documents are locked and re-inserting them
 * would break numbering. Restore those from the JSON backup instead.
 */
import { supabase } from '@/integrations/supabase/client';
import { toCsv as csvDocument } from '@/lib/csv';

export interface SheetSpec {
  table: string;
  label: string;
  group: string;
  /** Safe to edit and load back through the bulk loader. */
  importable: boolean;
  /** Plain-language line for the README. */
  about: string;
}

export const SHEETS: SheetSpec[] = [
  // Projects and clinical
  { table: 'patients', label: 'Projects (patients)', group: 'Projects', importable: true, about: 'One row per project/case, with the clinic, doctor and lab records it belongs to.' },
  { table: 'phases', label: 'Phases', group: 'Projects', importable: false, about: 'Treatment phases under each project.' },
  { table: 'treatment_plans', label: 'Treatment plans', group: 'Projects', importable: false, about: 'Plans under each phase.' },
  { table: 'treatment_plan_options', label: 'Plan options', group: 'Projects', importable: false, about: 'Alternative options offered on a plan.' },
  { table: 'plan_sections', label: 'Plan sections', group: 'Projects', importable: false, about: 'Images, videos and text blocks inside a plan.' },
  { table: 'plan_remarks', label: 'Plan remarks', group: 'Projects', importable: false, about: 'Comments left on plans.' },
  { table: 'clinical_notes', label: 'Clinical notes', group: 'Clinical', importable: false, about: 'SOAP notes.' },
  { table: 'clinical_findings', label: 'Clinical findings', group: 'Clinical', importable: false, about: 'Charted findings per tooth/site.' },
  { table: 'procedure_records', label: 'Procedures', group: 'Clinical', importable: false, about: 'Procedures performed, with who performed them.' },
  { table: 'patient_notes', label: 'Project ledger notes', group: 'Clinical', importable: false, about: 'Free-text ledger entries on a project.' },
  { table: 'visits', label: 'Visits', group: 'Clinical', importable: false, about: 'Recorded visits.' },
  { table: 'appointments', label: 'Appointments', group: 'Clinical', importable: false, about: 'Booked, confirmed and past appointments.' },
  { table: 'patient_consents', label: 'Consent requests', group: 'Clinical', importable: false, about: 'Consents requested from patients.' },
  { table: 'signed_consents', label: 'Signed consents', group: 'Clinical', importable: false, about: 'Consents actually signed, with their audit fields.' },
  { table: 'consent_templates', label: 'Consent templates', group: 'Clinical', importable: true, about: 'Reusable consent wording.' },

  // Cases and production
  { table: 'case_requests', label: 'Case requests', group: 'Cases', importable: false, about: 'Work requests submitted by clinics and doctors.' },
  { table: 'case_request_items', label: 'Case request items', group: 'Cases', importable: false, about: 'Line items on each case request.' },
  { table: 'production_jobs', label: 'Production jobs', group: 'Production', importable: false, about: 'Jobs on the production floor.' },
  { table: 'production_stages', label: 'Production stages', group: 'Production', importable: false, about: 'Stage history for each job.' },
  { table: 'production_batches', label: 'Production batches', group: 'Production', importable: false, about: 'Batches grouping jobs.' },
  { table: 'device_lots', label: 'Device lots', group: 'Production', importable: false, about: 'Manufactured device lots.' },
  { table: 'aligner_lots', label: 'Aligner lots', group: 'Production', importable: false, about: 'Aligner lots.' },
  { table: 'aligner_treatments', label: 'Aligner treatments', group: 'Production', importable: false, about: 'Aligner treatment plans and schedules.' },
  { table: 'aligner_changes', label: 'Aligner changes', group: 'Production', importable: false, about: 'Aligner change log.' },
  { table: 'shipments', label: 'Shipments', group: 'Production', importable: false, about: 'Outbound shipments.' },
  { table: 'vendor_orders', label: 'Vendor orders', group: 'Production', importable: false, about: 'Orders placed on outside vendors.' },
  { table: 'inventory_items', label: 'Inventory items', group: 'Production', importable: true, about: 'Stock items with quantities and reorder levels.' },
  { table: 'inventory_transactions', label: 'Inventory movements', group: 'Production', importable: false, about: 'Every stock in/out movement.' },

  // Money
  { table: 'invoices', label: 'Invoices, estimates & credit notes', group: 'Money', importable: false, about: 'All money documents. The type column says which is which. Paid ones are locked.' },
  { table: 'receipts', label: 'Receipts (payments)', group: 'Money', importable: false, about: 'Payments received against invoices.' },
  { table: 'credit_lots', label: 'Credit lots', group: 'Money', importable: false, about: 'Credit balances and how they were applied.' },
  { table: 'credit_applications', label: 'Credit applications', group: 'Money', importable: false, about: 'Where each credit was spent.' },
  { table: 'expenses', label: 'Expenses', group: 'Money', importable: false, about: 'Recorded expenses.' },
  { table: 'fee_schedules', label: 'Fee schedules', group: 'Money', importable: true, about: 'Named price lists.' },
  { table: 'fee_schedule_lines', label: 'Fee schedule lines', group: 'Money', importable: true, about: 'The prices inside each fee schedule.' },
  { table: 'party_finance_terms', label: 'Settlement terms', group: 'Money', importable: true, about: 'Payment and settlement terms agreed per party.' },
  { table: 'contribution_claims', label: 'Contribution claims', group: 'Money', importable: false, about: 'Consultant/partner contribution claims.' },
  { table: 'contribution_postings', label: 'Contribution postings', group: 'Money', importable: false, about: 'Postings that settle those claims.' },

  // Catalogue
  { table: 'presets', label: 'Presets (rate cards & request types)', group: 'Catalogue', importable: true, about: 'Everything the app offers as a pickable item, with its price fields.' },
  { table: 'preset_sections', label: 'Preset sections', group: 'Catalogue', importable: true, about: 'Grouping of presets into sections.' },
  { table: 'product_categories', label: 'Product categories', group: 'Catalogue', importable: true, about: 'Shop categories.' },
  { table: 'products', label: 'Products', group: 'Catalogue', importable: true, about: 'Shop products.' },
  { table: 'product_variants', label: 'Product variants', group: 'Catalogue', importable: true, about: 'Sizes/options and prices per product.' },
  { table: 'clinical_codes', label: 'Clinical codes', group: 'Catalogue', importable: true, about: 'Procedure code list.' },

  // People, organisations, access
  { table: 'organisations', label: 'Organisations', group: 'Access', importable: true, about: 'The businesses in the system.' },
  { table: 'settings_entities', label: 'Records (clinic/doctor/lab/company/vendor)', group: 'Access', importable: true, about: 'The record each project points at. Deleting one loses that link.' },
  { table: 'profiles', label: 'People', group: 'Access', importable: true, about: 'Everyone with a login: name and email. Passwords are never exported.' },
  { table: 'user_roles', label: 'Roles', group: 'Access', importable: true, about: 'Which role each person holds.' },
  { table: 'entity_users', label: 'Record memberships', group: 'Access', importable: true, about: 'Which record each person is attached to — this is what makes projects visible.' },
  { table: 'user_assignments', label: 'Assignments', group: 'Access', importable: true, about: 'Direct grants of a clinic, doctor, lab, company or single project.' },
  { table: 'circles', label: 'Circles', group: 'Access', importable: true, about: 'Circles built around a record.' },
  { table: 'circle_members', label: 'Circle members', group: 'Access', importable: true, about: 'Who is in each Circle.' },
  { table: 'circle_resources', label: 'Circle resources', group: 'Access', importable: true, about: 'What each Circle shares.' },
  { table: 'permissions', label: 'Permission catalogue', group: 'Access', importable: false, about: 'The list of possible permissions. Fixed by the app.' },
  { table: 'role_permissions', label: 'Role permissions', group: 'Access', importable: true, about: 'Which permissions each role gets by default.' },
  { table: 'user_permission_overrides', label: 'Permission exceptions', group: 'Access', importable: true, about: 'Per-person grants and denials on top of the role.' },
  { table: 'org_modules', label: 'Organisation features', group: 'Access', importable: true, about: 'Which features each organisation has turned on.' },
  { table: 'member_invites', label: 'Invites', group: 'Access', importable: false, about: 'Outstanding invitations.' },

  // Files and history
  { table: 'assets', label: 'Files manifest', group: 'Files', importable: false, about: 'One row per stored file. The binaries come from the separate storage backup.' },
  { table: 'communications', label: 'Messages', group: 'History', importable: false, about: 'Messages and their attachments.' },
  { table: 'tasks', label: 'Tasks', group: 'History', importable: false, about: 'Tasks raised against projects.' },
  { table: 'audit_logs', label: 'History log', group: 'History', importable: false, about: 'Who did what, when, and from which device.' },
];

const PAGE_SIZE = 1000;

const SENSITIVE_KEY_FRAGMENTS = [
  'password', 'hint', 'pin_hash', 'secret', 'api_key', 'token_hash', 'access_token', 'refresh_token',
];

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase();
  return SENSITIVE_KEY_FRAGMENTS.some((f) => k.includes(f));
}

function redact(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const k of Object.keys(out)) if (isSensitiveKey(k)) out[k] = null;
  return out;
}

/** Flatten a cell so a spreadsheet reads it: objects/arrays become JSON text. */
export function flattenCell(v: unknown): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  return String(v);
}

/** Paged read of one table. Throws with the table name on failure. */
export async function fetchTable(table: string): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await (supabase.from(table as never) as never as {
      select: (s: string) => { range: (a: number, b: number) => Promise<{ data: unknown[] | null; error: { message: string } | null }> };
    })
      .select('*')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const batch = (data ?? []) as Record<string, unknown>[];
    all.push(...batch.map(redact));
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
}

/** Union of every key present, so no column is silently dropped. */
export function columnsOf(rows: Record<string, unknown>[]): string[] {
  const seen: string[] = [];
  const set = new Set<string>();
  for (const r of rows) {
    for (const k of Object.keys(r)) if (!set.has(k)) { set.add(k); seen.push(k); }
  }
  // `id` first so the round-trip column is impossible to miss.
  return seen.sort((a, b) => (a === 'id' ? -1 : b === 'id' ? 1 : 0));
}

/**
 * Excel refuses any cell longer than 32,767 characters. A few stored payloads
 * (message attachments, event bodies) exceed that, so the workbook copy is cut
 * with a visible marker. The CSV of the same dataset keeps the full value.
 */
export const EXCEL_CELL_LIMIT = 32767;

export function excelCell(v: unknown): string | number | boolean | null {
  const flat = flattenCell(v);
  if (typeof flat === 'string' && flat.length > EXCEL_CELL_LIMIT) {
    const marker = `… [truncated for Excel — full value in the CSV]`;
    return flat.slice(0, EXCEL_CELL_LIMIT - marker.length) + marker;
  }
  return flat;
}

export function csvFor(rows: Record<string, unknown>[]): { csv: string; columns: string[] } {

  const columns = columnsOf(rows);
  const flat = rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const c of columns) o[c] = flattenCell(r[c]);
    return o;
  });
  return { csv: columns.length ? csvDocument(columns, flat) : '', columns };
}

/** Excel sheet names: ≤31 chars, no []:*?/\, unique. */
export function sheetName(label: string, taken: Set<string>): string {
  let base = label.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
  let name = base;
  let n = 2;
  while (taken.has(name.toLowerCase())) {
    const suffix = ` ${n++}`;
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  taken.add(name.toLowerCase());
  return name;
}

export interface ExportRunReport {
  filename: string;
  bytes: number;
  datasets: Array<{ table: string; label: string; rows: number; columns: number; importable: boolean; error?: string }>;
}

export interface ExportProgress { done: number; total: number; label: string }

/**
 * Runs the whole export: reads every sheet, builds CSVs + one workbook +
 * README, zips, and hands back the blob plus a per-dataset report.
 */
export async function buildSpreadsheetExport(
  specs: SheetSpec[],
  onProgress?: (p: ExportProgress) => void,
): Promise<{ blob: Blob; report: ExportRunReport; generatedAt: Date }> {
  const [{ default: JSZip }, XLSX] = await Promise.all([import('jszip'), import('xlsx')]);
  const zip = new JSZip();
  const wb = XLSX.utils.book_new();
  const taken = new Set<string>();
  const generatedAt = new Date();
  const datasets: ExportRunReport['datasets'] = [];

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    onProgress?.({ done: i, total: specs.length, label: spec.label });
    try {
      const rows = await fetchTable(spec.table);
      const { csv, columns } = csvFor(rows);
      zip.file(`csv/${spec.table}.csv`, `\uFEFF${csv}`);
      const aoa: (string | number | boolean | null)[][] = [columns];
      for (const r of rows) aoa.push(columns.map((c) => excelCell(r[c])));
      const ws = XLSX.utils.aoa_to_sheet(aoa.length > 1 ? aoa : [columns.length ? columns : ['(no rows)']]);
      ws['!freeze'] = { xSplit: 0, ySplit: 1 };
      XLSX.utils.book_append_sheet(wb, ws, sheetName(spec.label, taken));
      datasets.push({ table: spec.table, label: spec.label, rows: rows.length, columns: columns.length, importable: spec.importable });
    } catch (e) {
      datasets.push({
        table: spec.table, label: spec.label, rows: 0, columns: 0, importable: spec.importable,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  onProgress?.({ done: specs.length, total: specs.length, label: 'Packaging…' });

  const wbOut = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  zip.file('workbook.xlsx', wbOut);
  zip.file('README.md', readmeFor(datasets, generatedAt, specs));

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const filename = `snaponbraces_spreadsheets_${generatedAt.toISOString().replace(/[:T]/g, '-').slice(0, 19)}.zip`;
  return { blob, report: { filename, bytes: blob.size, datasets }, generatedAt };
}

export function readmeFor(
  datasets: ExportRunReport['datasets'],
  generatedAt: Date,
  specs: SheetSpec[],
): string {
  const about = new Map(specs.map((s) => [s.table, s.about]));
  const stamp = generatedAt.toISOString().replace('T', ' ').slice(0, 19);
  const total = datasets.reduce((s, d) => s + d.rows, 0);
  const line = (d: ExportRunReport['datasets'][number]) =>
    `| \`csv/${d.table}.csv\` | ${d.label} | ${d.error ? 'FAILED — ' + d.error : d.rows.toLocaleString()} | ${d.importable ? 'yes' : 'no'} | ${about.get(d.table) ?? ''} |`;

  return [
    `# Spreadsheet export — ${stamp} UTC`,
    '',
    `Datasets: ${datasets.length} · total rows: ${total.toLocaleString()}`,
    '',
    'Every dataset appears twice: as its own CSV in `csv/`, and as one sheet in',
    '`workbook.xlsx`. The CSVs are UTF-8 with a byte-order mark so Excel opens',
    'accented names correctly. Columns holding structured data (items, addresses,',
    'attachments) are written as JSON text in a single cell.',
    '',
    '## Files',
    '',
    '| File | What it is | Rows | Can be loaded back | Notes |',
    '| --- | --- | --- | --- | --- |',
    ...datasets.map(line),
    '',
    '## Loading data back',
    '',
    'Sheets marked **yes** can be edited and loaded back through Admin → Backup &',
    'Restore → Bulk load. Every such sheet carries an `id` column: a row whose `id`',
    'already exists is updated, a row with a blank `id` is created, and nothing is',
    'ever deleted by a load. The loader shows what it will create and update, and',
    'lists any row it cannot place, before you approve it.',
    '',
    'Sheets marked **no** are export-only: money documents are locked once paid and',
    'clinical history must not be re-keyed. To put those back, use the JSON backup',
    'ZIP from the same page — it restores in one transaction, in dependency order,',
    'and verifies its own checksums.',
    '',
    '## Passwords and files',
    '',
    'Logins and passwords are never exported. The people sheet restores the person,',
    'their role, permissions, organisation and attachments; each person then sets',
    'their own password from an invite.',
    '',
    'Stored files (scans, photos, documents) are NOT in this ZIP. Run *Storage',
    'backup (files)* on the same page in the same sitting and keep both together —',
    'the rows here point at those files.',
    '',
  ].join('\n');
}
