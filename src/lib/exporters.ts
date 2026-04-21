/**
 * Universal export utilities for any tabular dataset.
 *
 * Pure functions, no UI. CSV + JSON have zero dependencies. XLSX lazy-loads
 * SheetJS from CDN on first use so it doesn't bloat the initial bundle. PDF
 * uses the browser's native print engine via a generated HTML window — same
 * pattern as `case-pdf.ts`.
 */

export interface ExportColumn<T = Record<string, unknown>> {
  key: keyof T & string;
  label: string;
  /** Optional value formatter. Receives the raw row value. */
  format?: (value: unknown, row: T) => string | number;
}

function escCsv(v: unknown): string {
  if (v == null) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

function safeFilename(stem: string, ext: string): string {
  const slug = stem.replace(/[^a-z0-9-_]+/gi, '_').replace(/_+/g, '_').slice(0, 80) || 'export';
  const stamp = new Date().toISOString().slice(0, 10);
  return `${slug}_${stamp}.${ext}`;
}

function value<T>(row: T, col: ExportColumn<T>): string | number {
  const raw = (row as Record<string, unknown>)[col.key];
  if (col.format) return col.format(raw, row);
  if (raw == null) return '';
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === 'object') return JSON.stringify(raw);
  return raw as string | number;
}

/* ---------- CSV ---------- */
export function toCsv<T>(rows: T[], columns: ExportColumn<T>[], title = 'export'): void {
  const header = columns.map((c) => escCsv(c.label)).join(',');
  const body = rows.map((row) => columns.map((c) => escCsv(value(row, c))).join(',')).join('\n');
  const blob = new Blob([`${header}\n${body}`], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, safeFilename(title, 'csv'));
}

/* ---------- JSON ---------- */
export function toJson<T>(rows: T[], columns: ExportColumn<T>[], title = 'export'): void {
  const data = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const c of columns) out[c.label] = value(row, c);
    return out;
  });
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  triggerDownload(blob, safeFilename(title, 'json'));
}

/* ---------- XLSX (lazy SheetJS) ---------- */
// Minimal subset of SheetJS we use; loaded from CDN at runtime so no bundle cost.
interface SheetJsLib {
  utils: {
    aoa_to_sheet(data: unknown[][]): unknown;
    book_new(): { SheetNames: string[]; Sheets: Record<string, unknown> };
    book_append_sheet(wb: unknown, ws: unknown, name: string): void;
  };
  write(wb: unknown, opts: { type: 'array'; bookType: 'xlsx' }): ArrayBuffer;
}

let sheetJsPromise: Promise<SheetJsLib> | null = null;
async function loadSheetJs(): Promise<SheetJsLib> {
  if (sheetJsPromise) return sheetJsPromise;
  sheetJsPromise = new Promise((resolve, reject) => {
    const existing = (window as unknown as { XLSX?: SheetJsLib }).XLSX;
    if (existing) { resolve(existing); return; }
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.20.3/dist/xlsx.full.min.js';
    script.async = true;
    script.onload = () => {
      const X = (window as unknown as { XLSX?: SheetJsLib }).XLSX;
      if (X) resolve(X);
      else reject(new Error('SheetJS failed to load'));
    };
    script.onerror = () => reject(new Error('Could not load SheetJS from CDN'));
    document.head.appendChild(script);
  });
  return sheetJsPromise;
}

export async function toXlsx<T>(rows: T[], columns: ExportColumn<T>[], title = 'export'): Promise<void> {
  const X = await loadSheetJs();
  const data: (string | number)[][] = [columns.map((c) => c.label)];
  for (const row of rows) data.push(columns.map((c) => value(row, c)));
  const ws = X.utils.aoa_to_sheet(data);
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, title.slice(0, 30) || 'Sheet1');
  const out = X.write(wb, { type: 'array', bookType: 'xlsx' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  triggerDownload(blob, safeFilename(title, 'xlsx'));
}

/* ---------- PDF (print-stylesheet) ---------- */
export function exportListPdf<T>(title: string, columns: ExportColumn<T>[], rows: T[]): void {
  const esc = (v: unknown) => String(v ?? '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string));
  const head = columns.map((c) => `<th>${esc(c.label)}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${columns.map((c) => `<td>${esc(value(row, c))}</td>`).join('')}</tr>`)
    .join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font: 10px/1.4 -apple-system, system-ui, "Segoe UI", sans-serif; color: #1a1a1a; margin: 0; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  .meta { color: #666; font-size: 9px; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; background: #f5f5f5; padding: 5px 7px; font-weight: 600; border-bottom: 1px solid #ccc; font-size: 10px; }
  td { padding: 4px 7px; border-bottom: 1px solid #eee; vertical-align: top; }
  tr:nth-child(even) td { background: #fafafa; }
  .footer { margin-top: 12px; padding-top: 6px; border-top: 1px solid #ccc; font-size: 8px; color: #888; }
</style></head><body>
<h1>${esc(title)}</h1>
<div class="meta">Generated ${new Date().toLocaleString('en-GB')} · ${rows.length} row${rows.length === 1 ? '' : 's'}</div>
<table><thead><tr>${head}</tr></thead><tbody>${body || '<tr><td colspan="' + columns.length + '" style="text-align:center;color:#999;padding:20px">No data</td></tr>'}</tbody></table>
<div class="footer">${esc(title)} — exported from the Command Hub</div>
<script>window.onload=()=>setTimeout(()=>window.print(),250)</script>
</body></html>`;
  const w = window.open('', '_blank', 'width=1100,height=800');
  if (!w) {
    // Pop-up blocked → fall back to data: URL download
    const blob = new Blob([html], { type: 'text/html' });
    triggerDownload(blob, safeFilename(title, 'html'));
    return;
  }
  w.document.write(html);
  w.document.close();
}
