/**
 * Backup file integrity — checksums computed over the EXPORTED FILE contents.
 *
 * Two different checksums exist in this system and they answer different
 * questions. Keep them apart:
 *
 *   • `manifest.table_checksums` come from `public.backup_manifest()` and
 *     describe the LIVE DATABASE at export time. They answer "what did the
 *     database look like when this ZIP was made".
 *   • `manifest.file_checksums` (this module) are computed over the rows that
 *     were actually written into `data/<table>.json`. They answer "is this file
 *     still exactly what was exported" — truncation, hand-editing, a partially
 *     downloaded ZIP, or a re-zipped folder all break them.
 *
 * Restore verifies the second kind before anything reaches the database. A
 * mismatch is fatal, not a warning: a silently truncated backup restored in
 * replace mode is the worst possible outcome.
 */

export interface FileChecksum {
  table: string;
  rows: number;
  /** SHA-256 over the canonical serialisation of the rows. */
  checksum: string;
}

export interface IntegrityIssue {
  table: string;
  kind: 'missing_checksum' | 'row_count' | 'checksum' | 'unexpected_table';
  detail: string;
}

export interface IntegrityResult {
  /** true when every parsed table matched its recorded checksum. */
  ok: boolean;
  /** false when the backup predates file checksums — restore is refused. */
  verifiable: boolean;
  checked: number;
  issues: IntegrityIssue[];
}

/**
 * Canonical serialisation: keys sorted so that JSON key order (which differs
 * between the API response and a re-serialised file) cannot change the hash.
 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Row order must not matter, so rows are hashed individually then sorted. */
export async function tableChecksum(rows: unknown[]): Promise<string> {
  const perRow = await Promise.all(rows.map(r => sha256Hex(canonical(r))));
  perRow.sort();
  return sha256Hex(perRow.join('\n'));
}

export async function computeFileChecksums(
  tables: Record<string, unknown[]>
): Promise<FileChecksum[]> {
  const out: FileChecksum[] = [];
  for (const table of Object.keys(tables).sort()) {
    const rows = tables[table] ?? [];
    out.push({ table, rows: rows.length, checksum: await tableChecksum(rows) });
  }
  return out;
}

/**
 * Verify parsed backup rows against the `file_checksums` recorded in the
 * manifest. A backup with no `file_checksums` block is reported as
 * `verifiable: false` — the caller must refuse the restore.
 */
export async function verifyBackupIntegrity(
  tables: Record<string, unknown[]>,
  recorded: FileChecksum[] | null | undefined
): Promise<IntegrityResult> {
  if (!recorded || recorded.length === 0) {
    return { ok: false, verifiable: false, checked: 0, issues: [] };
  }
  const byTable = new Map(recorded.map(r => [r.table, r]));
  const issues: IntegrityIssue[] = [];
  let checked = 0;

  for (const [table, rows] of Object.entries(tables)) {
    const rec = byTable.get(table);
    if (!rec) {
      issues.push({ table, kind: 'unexpected_table', detail: 'Present in the file but absent from the manifest' });
      continue;
    }
    checked++;
    if (rec.rows !== rows.length) {
      issues.push({
        table, kind: 'row_count',
        detail: `manifest recorded ${rec.rows} rows, file holds ${rows.length}`,
      });
      continue;
    }
    const actual = await tableChecksum(rows);
    if (actual !== rec.checksum) {
      issues.push({
        table, kind: 'checksum',
        detail: `content changed since export (${rec.checksum.slice(0, 10)}… → ${actual.slice(0, 10)}…)`,
      });
    }
  }

  return { ok: issues.length === 0, verifiable: true, checked, issues };
}