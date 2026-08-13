/**
 * Shared RFC 4180 CSV utilities.
 *
 * Every importer/exporter in the app must use these instead of `split(',')`:
 * a quoted field containing a comma, a newline or an escaped quote ("")
 * silently corrupts naive splitting.
 */

/** Parse a full CSV document into a matrix of raw string cells. */
export function parseCsvMatrix(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += c;
      continue;
    }
    if (c === '"') { inQuotes = true; continue; }
    if (c === ',') { row.push(cell); cell = ''; continue; }
    if (c === '\r') { if (src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += c;
  }
  row.push(cell);
  rows.push(row);

  return rows.filter((r) => r.some((v) => v.trim().length > 0));
}

export type CsvRecord = Record<string, string>;

/** Normalise a header cell to a snake_case key. */
export function normaliseHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, '_');
}

/**
 * Parse a CSV document with a header row into keyed records.
 * Header cells are normalised to snake_case; missing cells become ''.
 */
export function parseCsvRecords(text: string): { headers: string[]; records: CsvRecord[] } {
  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) return { headers: matrix[0]?.map(normaliseHeader) ?? [], records: [] };
  const headers = matrix[0].map(normaliseHeader);
  const records = matrix.slice(1).map((line) => {
    const rec: CsvRecord = {};
    headers.forEach((h, j) => { rec[h] = (line[j] ?? '').trim(); });
    return rec;
  });
  return { headers, records };
}

/** Quote a single value for CSV output. */
export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Serialise records to a CSV document using the given column order. */
export function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  return [headers.join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))].join('\r\n');
}

/** Trigger a browser download of a CSV document. */
export function downloadCsv(filename: string, content: string) {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

/** Split a pipe- or comma-separated multi-value cell into trimmed parts. */
export function splitMultiValue(cell: string): string[] {
  return cell
    .split(/[|,]/)
    .map((v) => v.trim())
    .filter(Boolean);
}