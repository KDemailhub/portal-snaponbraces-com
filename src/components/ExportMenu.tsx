/**
 * ExportMenu — universal CSV / Excel / JSON / PDF dropdown for any list page.
 *
 * Usage:
 *   <ExportMenu title="Invoices" rows={data} columns={[
 *     { key: 'invoice_number', label: 'Invoice #' },
 *     { key: 'amount_usd', label: 'Amount', format: (v) => `$${v}` },
 *   ]} />
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Download, FileSpreadsheet, FileJson, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { toCsv, toJson, toXlsx, exportListPdf, type ExportColumn } from '@/lib/exporters';

interface Props<T> {
  title: string;
  rows: T[];
  columns: ExportColumn<T>[];
  size?: 'sm' | 'default';
  variant?: 'outline' | 'ghost' | 'default' | 'secondary';
  disabled?: boolean;
  /** Optional label override. Default: "Export". */
  label?: string;
}

export function ExportMenu<T>({ title, rows, columns, size = 'sm', variant = 'outline', disabled, label = 'Export' }: Props<T>) {
  const [busy, setBusy] = useState(false);
  const empty = !rows || rows.length === 0;

  const run = async (kind: 'csv' | 'json' | 'xlsx' | 'pdf') => {
    if (empty) { toast.message('Nothing to export', { description: 'The list is empty.' }); return; }
    try {
      setBusy(true);
      if (kind === 'csv') toCsv(rows, columns, title);
      else if (kind === 'json') toJson(rows, columns, title);
      else if (kind === 'pdf') exportListPdf(title, columns, rows);
      else if (kind === 'xlsx') await toXlsx(rows, columns, title);
      toast.success(`Exported ${rows.length} row${rows.length === 1 ? '' : 's'} as ${kind.toUpperCase()}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Export failed';
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} size={size} disabled={disabled || busy} className="gap-2">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onClick={() => run('csv')}>
          <FileText className="h-4 w-4 mr-2" /> CSV
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run('xlsx')}>
          <FileSpreadsheet className="h-4 w-4 mr-2" /> Excel (.xlsx)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run('json')}>
          <FileJson className="h-4 w-4 mr-2" /> JSON
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run('pdf')}>
          <FileText className="h-4 w-4 mr-2" /> PDF (print)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default ExportMenu;
