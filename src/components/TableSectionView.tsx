import type { TableSectionData } from './TableSectionEditor';

interface Props {
  data: TableSectionData | null | undefined;
  caption?: string | null;
}

/**
 * A leading row with a label but no cell values is the heading for the
 * row-label column (e.g. "Stage / Step"); show it in the corner instead of as a data row.
 */
export function splitCornerRow(data: TableSectionData) {
  const [first, ...rest] = data.rows ?? [];
  const isCorner = !!first && !!first.label?.trim() && data.columns.every(c => !String(first.cells?.[c.id] ?? '').trim());
  return isCorner ? { corner: first.label, rows: rest } : { corner: '', rows: data.rows ?? [] };
}

/** Read-only renderer for table sections (shared report, journey view, portal). */
export default function TableSectionView({ data, caption }: Props) {
  if (!data || !data.columns?.length) return null;
  const { corner, rows } = splitCornerRow(data);
  return (
    <div className="space-y-2">
      {caption && <h4 className="text-sm font-semibold">{caption}</h4>}
      <div
        className="overflow-x-auto overflow-y-auto rounded-lg border border-border/50 max-h-[70vh] print:max-h-none print:overflow-visible"
      >
        <table className="min-w-full text-sm border-collapse">
          <thead className="bg-muted/40 sticky top-0 z-10">
            <tr>
              <th className="text-left py-1.5 px-2 border-b border-border/50 sticky left-0 bg-muted/40 z-20 print:static font-medium">{corner || '\u00a0'}</th>
              {data.columns.map(c => (
                <th key={c.id} className="text-left py-1.5 px-2 border-b border-l border-border/50 font-medium">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-t border-border/30">
                <th scope="row" className="text-left py-1.5 px-2 font-medium bg-card sticky left-0 z-10 print:static">{r.label}</th>
                {data.columns.map(c => (
                  <td key={c.id} className="py-1.5 px-2 border-l border-border/30 align-top whitespace-pre-wrap">{r.cells?.[c.id] || ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
