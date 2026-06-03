import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Plus, Trash2 } from 'lucide-react';

export interface TableSectionData {
  columns: { id: string; label: string }[];
  rows: { id: string; label: string; cells: Record<string, string> }[];
}

export function emptyTableData(): TableSectionData {
  return {
    columns: [
      { id: crypto.randomUUID(), label: 'Column 1' },
      { id: crypto.randomUUID(), label: 'Column 2' },
    ],
    rows: [
      { id: crypto.randomUUID(), label: 'Row 1', cells: {} },
      { id: crypto.randomUUID(), label: 'Row 2', cells: {} },
    ],
  };
}

interface Props {
  data: TableSectionData | null | undefined;
  onChange: (next: TableSectionData) => void;
  disabled?: boolean;
}

export default function TableSectionEditor({ data, onChange, disabled }: Props) {
  const safe: TableSectionData = data && data.columns && data.rows ? data : emptyTableData();

  const setCols = (columns: TableSectionData['columns']) => onChange({ ...safe, columns });
  const setRows = (rows: TableSectionData['rows']) => onChange({ ...safe, rows });

  const addCol = () => setCols([...safe.columns, { id: crypto.randomUUID(), label: `Column ${safe.columns.length + 1}` }]);
  const addRow = () => setRows([...safe.rows, { id: crypto.randomUUID(), label: `Row ${safe.rows.length + 1}`, cells: {} }]);
  const delCol = (id: string) => setCols(safe.columns.filter(c => c.id !== id));
  const delRow = (id: string) => setRows(safe.rows.filter(r => r.id !== id));
  const renameCol = (id: string, label: string) => setCols(safe.columns.map(c => c.id === id ? { ...c, label } : c));
  const renameRow = (id: string, label: string) => setRows(safe.rows.map(r => r.id === id ? { ...r, label } : r));
  const setCell = (rowId: string, colId: string, v: string) =>
    setRows(safe.rows.map(r => r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: v } } : r));

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-md border border-border/50">
        <table className="min-w-full text-xs border-collapse">
          <thead>
            <tr className="bg-muted/40">
              <th className="text-left p-1.5 border-b border-border/50 sticky left-0 bg-muted/40 z-10 min-w-[8rem]">Row \ Col</th>
              {safe.columns.map(c => (
                <th key={c.id} className="p-1 border-b border-l border-border/50 min-w-[8rem]">
                  <div className="flex items-center gap-1">
                    <Input value={c.label} onChange={e => renameCol(c.id, e.target.value)} className="h-7 text-xs" disabled={disabled} />
                    {!disabled && <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive shrink-0" onClick={() => delCol(c.id)}><Trash2 className="w-3 h-3" /></Button>}
                  </div>
                </th>
              ))}
              {!disabled && <th className="p-1 border-b border-l border-border/50 w-10"><Button variant="ghost" size="icon" className="h-6 w-6" onClick={addCol}><Plus className="w-3 h-3" /></Button></th>}
            </tr>
          </thead>
          <tbody>
            {safe.rows.map(r => (
              <tr key={r.id} className="border-t border-border/50">
                <td className="p-1 border-r border-border/50 sticky left-0 bg-card z-10">
                  <div className="flex items-center gap-1">
                    <Input value={r.label} onChange={e => renameRow(r.id, e.target.value)} className="h-7 text-xs" disabled={disabled} />
                    {!disabled && <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive shrink-0" onClick={() => delRow(r.id)}><Trash2 className="w-3 h-3" /></Button>}
                  </div>
                </td>
                {safe.columns.map(c => (
                  <td key={c.id} className="p-0.5 border-l border-border/50 align-top">
                    <Input
                      value={r.cells[c.id] || ''}
                      onChange={e => setCell(r.id, c.id, e.target.value)}
                      className="h-7 text-xs border-0 shadow-none focus-visible:ring-1"
                      disabled={disabled}
                    />
                  </td>
                ))}
                {!disabled && <td />}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled && (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={addRow}><Plus className="w-3 h-3 mr-1" /> Add Row</Button>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={addCol}><Plus className="w-3 h-3 mr-1" /> Add Column</Button>
        </div>
      )}
    </div>
  );
}