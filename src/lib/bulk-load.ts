/**
 * bulk-load — load edited spreadsheet sheets back into the database.
 *
 * Only the sheets the export marks `importable` may be loaded. Money and
 * clinical history is export-only (paid documents are locked, numbering must
 * not be re-keyed) — those come back from the JSON backup ZIP instead.
 *
 * Rules, deliberately narrow:
 *  - a row whose `id` already exists is UPDATED; a row with a blank `id` is
 *    CREATED; nothing is ever deleted by a load;
 *  - every write goes through the ordinary signed-in client, so RLS, roles and
 *    permissions apply exactly as if the row had been typed into the app;
 *  - a column the table does not have is dropped and reported, never guessed;
 *  - blank cells are left alone rather than written as empty values, so a
 *    partially filled sheet cannot wipe existing data;
 *  - new logins cannot be created from a sheet (passwords live in the sign-in
 *    system) — those rows are reported as needing an invite.
 */
import { supabase } from '@/integrations/supabase/client';
import { parseCsvRecords } from '@/lib/csv';
import { SHEETS, type SheetSpec } from '@/lib/spreadsheet-export';

/** Sheets that may be loaded back, in dependency order (parents first). */
export const LOAD_ORDER: string[] = [
  'organisations',
  'settings_entities',
  'profiles',
  'user_roles',
  'entity_users',
  'user_assignments',
  'circles',
  'circle_members',
  'circle_resources',
  'role_permissions',
  'user_permission_overrides',
  'org_modules',
  'preset_sections',
  'presets',
  'product_categories',
  'products',
  'product_variants',
  'clinical_codes',
  'consent_templates',
  'inventory_items',
  'fee_schedules',
  'fee_schedule_lines',
  'party_finance_terms',
  'patients',
];

export const LOADABLE_SHEETS: SheetSpec[] = LOAD_ORDER
  .map((t) => SHEETS.find((s) => s.table === t))
  .filter((s): s is SheetSpec => Boolean(s) && s!.importable);

/** Hard cap per sheet, so a mistaken paste of a huge file fails loudly first. */
export const MAX_ROWS_PER_SHEET = 5000;

export interface RowIssue { line: number; reason: string }

export interface SheetPlan {
  table: string;
  label: string;
  /** Rows whose id matches an existing row. */
  updates: Array<{ line: number; id: string; values: Record<string, unknown> }>;
  /** Rows with a blank id. */
  creates: Array<{ line: number; values: Record<string, unknown> }>;
  /** Rows that cannot be placed, each with the plain reason. */
  skipped: RowIssue[];
  /** Columns in the file that the table does not have. */
  unknownColumns: string[];
  /** Fatal problem with the whole sheet (unreadable, not loadable, too big). */
  error?: string;
}

export interface LoadPlan {
  sheets: SheetPlan[];
  ignoredFiles: string[];
}

/** Cast a CSV cell to something PostgREST accepts, or `undefined` to skip it. */
export function cellValue(raw: string): unknown {
  const v = raw.trim();
  if (v === '') return undefined;
  if (v === 'null' || v === 'NULL') return null;
  if (v === 'true' || v === 'TRUE') return true;
  if (v === 'false' || v === 'FALSE') return false;
  if (v.startsWith('{') || v.startsWith('[')) {
    try { return JSON.parse(v); } catch { return v; }
  }
  return v;
}

/** Columns never accepted from a sheet — the database owns them. */
const READ_ONLY_COLUMNS = new Set([
  'created_at', 'updated_at', 'deleted_at', 'is_deleted', 'deleted_by',
  'locked_at', 'locked_by', 'search_vector',
]);

/** Learn a table's real columns from one row; empty tables accept the header. */
async function columnsForTable(table: string): Promise<Set<string> | null> {
  const { data, error } = await (supabase.from(table as never) as never as {
    select: (s: string) => { limit: (n: number) => Promise<{ data: unknown[] | null; error: { message: string } | null }> };
  }).select('*').limit(1);
  if (error) throw new Error(error.message);
  const first = (data ?? [])[0] as Record<string, unknown> | undefined;
  return first ? new Set(Object.keys(first)) : null;
}

async function existingIds(table: string): Promise<Set<string>> {
  const ids = new Set<string>();
  let from = 0;
  for (;;) {
    const { data, error } = await (supabase.from(table as never) as never as {
      select: (s: string) => { range: (a: number, b: number) => Promise<{ data: unknown[] | null; error: { message: string } | null }> };
    }).select('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as Array<{ id?: string }>;
    for (const r of batch) if (r.id) ids.add(r.id);
    if (batch.length < 1000) break;
    from += 1000;
  }
  return ids;
}

/** Build the dry run for one sheet's CSV text. */
export async function planSheet(spec: SheetSpec, text: string): Promise<SheetPlan> {
  const plan: SheetPlan = { table: spec.table, label: spec.label, updates: [], creates: [], skipped: [], unknownColumns: [] };
  let records: ReturnType<typeof parseCsvRecords>;
  try {
    records = parseCsvRecords(text);
  } catch (e) {
    plan.error = `The file could not be read: ${e instanceof Error ? e.message : String(e)}`;
    return plan;
  }
  if (!records.headers.includes('id')) {
    plan.error = 'This sheet has no "id" column, so rows cannot be matched. Export it again and edit that copy.';
    return plan;
  }
  if (records.records.length > MAX_ROWS_PER_SHEET) {
    plan.error = `${records.records.length.toLocaleString()} rows is more than this loader accepts at once (${MAX_ROWS_PER_SHEET.toLocaleString()}).`;
    return plan;
  }

  let known: Set<string> | null;
  let ids: Set<string>;
  try {
    known = await columnsForTable(spec.table);
    ids = await existingIds(spec.table);
  } catch (e) {
    plan.error = `The current data could not be read, so nothing can be compared: ${e instanceof Error ? e.message : String(e)}`;
    return plan;
  }

  const usable = records.headers.filter((h) => {
    if (h === 'id') return false;
    if (READ_ONLY_COLUMNS.has(h)) return false;
    if (known && !known.has(h)) { plan.unknownColumns.push(h); return false; }
    return true;
  });

  records.records.forEach((rec, i) => {
    const line = i + 2; // header is line 1
    const values: Record<string, unknown> = {};
    for (const h of usable) {
      const v = cellValue(rec[h] ?? '');
      if (v !== undefined) values[h] = v;
    }
    const id = (rec['id'] ?? '').trim();
    if (id) {
      if (!ids.has(id)) {
        plan.skipped.push({ line, reason: `No existing row has id ${id}. Clear the id to create it as new, or fix the id.` });
        return;
      }
      if (Object.keys(values).length === 0) {
        plan.skipped.push({ line, reason: 'Nothing to change — every cell is blank.' });
        return;
      }
      plan.updates.push({ line, id, values });
      return;
    }
    if (spec.table === 'profiles') {
      plan.skipped.push({ line, reason: 'A new person cannot be created from a sheet — invite them so they set their own password, then load their role and attachments.' });
      return;
    }
    if (Object.keys(values).length === 0) {
      plan.skipped.push({ line, reason: 'Empty row.' });
      return;
    }
    plan.creates.push({ line, values });
  });

  return plan;
}

/**
 * Build the dry run from a set of files. Accepts single CSVs or a ZIP produced
 * by the spreadsheet export (its `csv/<table>.csv` entries).
 */
export async function planLoad(files: File[]): Promise<LoadPlan> {
  const texts = new Map<string, string>(); // table -> csv text
  const ignoredFiles: string[] = [];

  const claim = (name: string, text: string) => {
    const base = name.split('/').pop() ?? name;
    const table = base.replace(/\.csv$/i, '');
    const spec = LOADABLE_SHEETS.find((s) => s.table === table);
    if (!spec) { ignoredFiles.push(base); return; }
    texts.set(table, text);
  };

  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files).filter((f) => !f.dir && /\.csv$/i.test(f.name));
      for (const entry of entries) claim(entry.name, await entry.async('string'));
    } else if (/\.csv$/i.test(file.name)) {
      claim(file.name, await file.text());
    } else {
      ignoredFiles.push(file.name);
    }
  }

  const sheets: SheetPlan[] = [];
  for (const spec of LOADABLE_SHEETS) {
    const text = texts.get(spec.table);
    if (text === undefined) continue;
    sheets.push(await planSheet(spec, text));
  }
  return { sheets, ignoredFiles };
}

export interface SheetResult {
  table: string;
  label: string;
  created: number;
  updated: number;
  failed: RowIssue[];
}

/** Apply an approved plan, sheet by sheet, row by row, parents first. */
export async function applyLoad(plan: LoadPlan): Promise<SheetResult[]> {
  const results: SheetResult[] = [];
  const ordered = LOAD_ORDER
    .map((t) => plan.sheets.find((s) => s.table === t))
    .filter((s): s is SheetPlan => Boolean(s) && !s!.error);

  for (const sheet of ordered) {
    const result: SheetResult = { table: sheet.table, label: sheet.label, created: 0, updated: 0, failed: [] };
    const table = supabase.from(sheet.table as never) as never as {
      update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => Promise<{ error: { message: string } | null }> };
      insert: (v: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
    };

    for (const row of sheet.updates) {
      const { error } = await table.update(row.values).eq('id', row.id);
      if (error) result.failed.push({ line: row.line, reason: error.message });
      else result.updated++;
    }
    for (const row of sheet.creates) {
      const { error } = await table.insert(row.values);
      if (error) result.failed.push({ line: row.line, reason: error.message });
      else result.created++;
    }
    results.push(result);
  }
  return results;
}
