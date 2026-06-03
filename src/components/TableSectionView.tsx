import type { TableSectionData } from './TableSectionEditor';

interface Props {
  data: TableSectionData | null | undefined;
  caption?: string | null;
}

/** Read-only renderer for table sections (shared report, journey view, portal). */
export default function TableSectionView({ data, caption }: Props) {
  if (!data || !data.columns?.length) return null;
  return (
    <div className="space-y-2">
      {caption && <h4 className="text-sm font-semibold">{caption}</h4>}
      <div
        className="overflow-x-auto overflow-y-auto rounded-lg border border-border/50 max-h-[70vh] print:max-h-none print:overflow-visible"
      >
        <table className="min-w-full text-sm border-collapse">
          <thead className="bg-muted/40 sticky top-0 z-10">
            <tr>
              <th className="text-left py-1.5 px-2 border-b border-border/50 sticky left-0 bg-muted/40 z-20 print:static">&nbsp;</th>
              {data.columns.map(c => (
                <th key={c.id} className="text-left py-1.5 px-2 border-b border-l border-border/50 font-medium">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map(r => (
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