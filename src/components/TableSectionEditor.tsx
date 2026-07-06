import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Trash2, ClipboardPaste, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { useState } from 'react';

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
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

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

  /**
   * Parse clipboard text (Excel / Sheets default = TSV; CSV also handled)
   * and overwrite the table. First row becomes column headers; first cell of
   * each subsequent row becomes that row's label. Grid grows to fit.
   */
  const parseTabular = (text: string): TableSectionData | null => {
    const trimmed = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/,'');
    if (!trimmed) return null;
    const lines = trimmed.split('\n');
    const splitter = lines[0].includes('\t') ? '\t' : ',';
    const matrix = lines.map(l => l.split(splitter));
    if (matrix.length < 2 || matrix[0].length < 2) return null;
    const header = matrix[0];
    const colLabels = header.slice(1).map(h => h.trim() || 'Column');
    const columns = colLabels.map(label => ({ id: crypto.randomUUID(), label }));
    const rows = matrix.slice(1).map(rowArr => {
      const cells: Record<string, string> = {};
      columns.forEach((c, i) => { cells[c.id] = (rowArr[i + 1] ?? '').trim(); });
      return { id: crypto.randomUUID(), label: (rowArr[0] ?? '').trim() || 'Row', cells };
    });
    return { columns, rows };
  };

  const applyPasted = (text: string) => {
    const next = parseTabular(text);
    if (!next) { toast.error('Clipboard is empty or not tabular data'); return false; }
    onChange(next);
    toast.success(`Imported ${next.rows.length} row(s) × ${next.columns.length} col(s)`);
    return true;
  };

  // Try the async Clipboard API first (works when browser grants permission);
  // if it throws (Safari, iframe, insecure context) open a small dialog with a
  // textarea so users can Ctrl+V into it as a reliable fallback.
  const handlePaste = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    try {
      const text = await navigator.clipboard.readText();
      if (text && applyPasted(text)) return;
    } catch { /* fall through */ }
    setPasteText('');
    setPasteOpen(true);
  };

  const handleCopy = async () => {
    const header = ['', ...safe.columns.map(c => c.label)].join('\t');
    const body = safe.rows.map(r => [r.label, ...safe.columns.map(c => r.cells[c.id] ?? '')].join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText([header, body].join('\n'));
      toast.success('Table copied as TSV');
    } catch {
      toast.error('Clipboard blocked by browser');
    }
  };

  /** Cell-level paste: if user pastes tabular data into a single cell, expand
   *  it across the grid starting from that cell. */
  const onCellPaste = (rowIdx: number, colIdx: number) => (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData?.getData('text') ?? '';
    if (!text.includes('\t') && !text.includes('\n')) return; // single value — let default handler run
    e.preventDefault();
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/,'').split('\n');
    const matrix = lines.map(l => l.split('\t'));
    let rows = safe.rows;
    let columns = safe.columns;
    // Grow rows / columns as needed
    const neededRows = rowIdx + matrix.length;
    const neededCols = colIdx + Math.max(...matrix.map(m => m.length));
    while (columns.length < neededCols) {
      columns = [...columns, { id: crypto.randomUUID(), label: `Column ${columns.length + 1}` }];
    }
    while (rows.length < neededRows) {
      rows = [...rows, { id: crypto.randomUUID(), label: `Row ${rows.length + 1}`, cells: {} }];
    }
    const nextRows = rows.map((r, ri) => {
      if (ri < rowIdx || ri >= rowIdx + matrix.length) return r;
      const line = matrix[ri - rowIdx];
      const cells = { ...r.cells };
      line.forEach((v, ci) => {
        const targetCol = columns[colIdx + ci];
        if (targetCol) cells[targetCol.id] = v;
      });
      return { ...r, cells };
    });
    onChange({ columns, rows: nextRows });
  };

  return (
    <div className="space-y-2">
      {!disabled && (
        <div className="flex flex-wrap gap-1 justify-end">
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={handlePaste}>
            <ClipboardPaste className="w-3 h-3 mr-1" /> Paste from Excel
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleCopy(); }}>
            <Copy className="w-3 h-3 mr-1" /> Copy table
          </Button>
        </div>
      )}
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
            {safe.rows.map((r, ri) => (
              <tr key={r.id} className="border-t border-border/50">
                <td className="p-1 border-r border-border/50 sticky left-0 bg-card z-10">
                  <div className="flex items-center gap-1">
                    <Input value={r.label} onChange={e => renameRow(r.id, e.target.value)} className="h-7 text-xs" disabled={disabled} />
                    {!disabled && <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive shrink-0" onClick={() => delRow(r.id)}><Trash2 className="w-3 h-3" /></Button>}
                  </div>
                </td>
                {safe.columns.map((c, ci) => (
                  <td key={c.id} className="p-0.5 border-l border-border/50 align-top">
                    <Input
                      value={r.cells[c.id] || ''}
                      onChange={e => setCell(r.id, c.id, e.target.value)}
                      onPaste={disabled ? undefined : onCellPaste(ri, ci)}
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
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={(e) => { e.preventDefault(); addRow(); }}><Plus className="w-3 h-3 mr-1" /> Add Row</Button>
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={(e) => { e.preventDefault(); addCol(); }}><Plus className="w-3 h-3 mr-1" /> Add Column</Button>
        </div>
      )}

      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Paste from Excel / Sheets</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Copy your rows in Excel or Google Sheets, then press Ctrl/Cmd + V below. The first row becomes column headers; the first cell of each row becomes that row's label.
          </p>
          <Textarea
            autoFocus
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Row\\tCol A\\tCol B\\nR1\\t1\\t2'}
            rows={8}
            className="font-mono text-xs"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPasteOpen(false)}>Cancel</Button>
            <Button
              type="button"
              onClick={() => {
                if (applyPasted(pasteText)) setPasteOpen(false);
              }}
            >
              Import
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}